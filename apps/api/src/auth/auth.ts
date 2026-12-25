import { accounts, newId, sessions, users, verifications, type Database } from '@gym/db';
import { LOCALES, type Locale } from '@gym/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import type { AppConfig } from '../config/config';
import type { EmailSender } from '../email/email-sender';
import { signInCodeEmail } from '../email/emails';
import { CLIENT_IP_HEADER } from '../http/request-guards';
import { CodeRequestLimits } from './email-throttle';

export const AUTH = Symbol('AUTH');

export const AUTH_BASE_PATH = '/api/auth';
export const CODE_LENGTH = 6;
export const CODE_VALID_MINUTES = 10;
export const CODE_ATTEMPTS = 3;
const SESSION_DAYS = 30;
const SEND_CODE_PATH = '/email-otp/send-verification-otp';
const SIGN_IN_PATH = '/sign-in/email-otp';
const SIGN_IN_FAILED = { code: 'INVALID_OTP', message: 'Invalid OTP' };
const DAY_SECONDS = 86_400;

export interface AuthDependencies {
  db: Database;
  config: AppConfig;
  emailSender: EmailSender;
  onEmailFailure: (error: unknown) => void;
}

function isFailure(returned: unknown): boolean {
  const statusCode = (returned as { statusCode?: unknown } | null)?.statusCode;
  return returned instanceof Error && typeof statusCode === 'number' && statusCode >= 400;
}

function asLocale(value: string | null | undefined): Locale {
  return LOCALES.find((locale) => locale === value) ?? 'bs';
}

export function createAuth({ db, config, emailSender, onEmailFailure }: AuthDependencies) {
  const codeLimits = new CodeRequestLimits(
    config.authLimits.codesPerEmail,
    config.authLimits.codesPerEmailAndClient,
    60 * 60_000,
  );
  const production = config.nodeEnv === 'production';

  async function deliverCode(email: string, code: string): Promise<void> {
    const [recipient] = await db
      .select({ email: users.email, locale: users.locale })
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    if (!recipient) {
      return;
    }
    await emailSender.send(
      signInCodeEmail(recipient.email, asLocale(recipient.locale), code, CODE_VALID_MINUTES),
    );
  }

  return betterAuth({
    appName: 'gym-membership',
    baseURL: config.authUrl,
    basePath: AUTH_BASE_PATH,
    secret: config.authSecret,
    trustedOrigins: [config.appOrigin],
    telemetry: { enabled: false },
    logger: { disabled: config.logLevel === 'silent' },
    database: drizzleAdapter(db, {
      provider: 'pg',
      usePlural: true,
      schema: { users, sessions, accounts, verifications },
    }),
    user: {
      additionalFields: {
        orgId: { type: 'string', required: true, input: false },
        role: { type: 'string', required: true, input: false },
        locale: { type: 'string', required: false, input: false },
      },
    },
    session: {
      expiresIn: SESSION_DAYS * DAY_SECONDS,
      updateAge: DAY_SECONDS,
      cookieCache: { enabled: false },
    },
    emailAndPassword: { enabled: false },
    advanced: {
      database: { generateId: () => newId() },
      cookiePrefix: 'gym',
      useSecureCookies: production,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: production },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    rateLimit: {
      enabled: true,
      storage: 'memory',
      window: 60,
      max: config.rateLimitPerMinute,
      customRules: {
        [SEND_CODE_PATH]: {
          window: 600,
          max: config.authLimits.codeRequestsPerIp,
        },
        [SIGN_IN_PATH]: { window: 600, max: config.authLimits.signInsPerIp },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        if (context.path !== SEND_CODE_PATH) {
          return;
        }
        if (context.body?.type !== 'sign-in') {
          throw new APIError('BAD_REQUEST', { message: 'Only sign-in codes can be requested.' });
        }
        const email = typeof context.body?.email === 'string' ? context.body.email : '';
        const clientIp = context.request?.headers.get(CLIENT_IP_HEADER) ?? 'unknown';
        if (!codeLimits.allow(email, clientIp)) {
          throw new APIError('TOO_MANY_REQUESTS', {
            message: 'Too many codes were requested for this email. Try again later.',
          });
        }
      }),
      after: createAuthMiddleware(async (context) => {
        if (context.path === SIGN_IN_PATH && isFailure(context.context.returned)) {
          throw new APIError('BAD_REQUEST', SIGN_IN_FAILED);
        }
      }),
    },
    plugins: [
      emailOTP({
        otpLength: CODE_LENGTH,
        expiresIn: CODE_VALID_MINUTES * 60,
        allowedAttempts: CODE_ATTEMPTS,
        storeOTP: 'hashed',
        disableSignUp: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== 'sign-in') {
            return;
          }
          void deliverCode(email, otp).catch(onEmailFailure);
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
