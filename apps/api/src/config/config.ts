import { createSecretKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';

export const APP_CONFIG = Symbol('APP_CONFIG');

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const BASE64_OF_32_BYTES = /^[A-Za-z0-9+/]{43}=$/;

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  API_DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\/.+/, {
    message: 'must be a postgresql:// connection string',
  }),
  DATABASE_URL: z.string().optional(),
  APP_URL: z.url(),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
  BETTER_AUTH_SECRET: z.string().min(32, { message: 'must be at least 32 characters' }),
  BETTER_AUTH_URL: z.url(),
  QR_SECRET_KEY: z.string().regex(BASE64_OF_32_BYTES, {
    message: 'must be 32 random bytes in base64, from: openssl rand -base64 32',
  }),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535),
  SMTP_SECURE: z.stringbool().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().min(3),
  AUTH_CODE_REQUESTS_PER_10_MINUTES: z.coerce.number().int().min(1).default(5),
  AUTH_SIGN_INS_PER_10_MINUTES: z.coerce.number().int().min(1).default(10),
  AUTH_CODES_PER_EMAIL_PER_HOUR: z.coerce.number().int().min(1).default(10),
  AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR: z.coerce.number().int().min(1).default(3),
});

export interface AuthLimits {
  codeRequestsPerIp: number;
  signInsPerIp: number;
  codesPerEmail: number;
  codesPerEmailAndClient: number;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  appOrigin: string;
  logLevel: (typeof LOG_LEVELS)[number];
  trustProxy: number;
  rateLimitPerMinute: number;
  authSecret: string;
  authUrl: string;
  qrSecretKey: KeyObject;
  smtp: SmtpConfig;
  emailFrom: string;
  authLimits: AuthLimits;
}

function databaseIdentity(connectionString: string): string | null {
  try {
    const url = new URL(connectionString.replace(/^postgres:/, 'postgresql:'));
    const host =
      url.hostname === '127.0.0.1' || url.hostname === '[::1]' ? 'localhost' : url.hostname;
    return `${decodeURIComponent(url.username)}@${host}:${url.port || '5432'}${url.pathname}`;
  } catch {
    return null;
  }
}

function fail(problem: string): never {
  throw new Error(`Invalid API configuration. ${problem}`);
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    fail(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
    );
  }
  const env = parsed.data;

  const apiIdentity = databaseIdentity(env.API_DATABASE_URL);
  if (!apiIdentity) {
    fail('API_DATABASE_URL: must be a postgresql:// connection string');
  }
  if (env.DATABASE_URL && databaseIdentity(env.DATABASE_URL) === apiIdentity) {
    fail('API_DATABASE_URL must be the gym_app login, not the owner login in DATABASE_URL.');
  }

  const appUrl = new URL(env.APP_URL);
  const authUrl = new URL(env.BETTER_AUTH_URL);
  if (env.NODE_ENV === 'production' && appUrl.protocol !== 'https:') {
    fail('APP_URL must use https in production.');
  }
  if (env.NODE_ENV === 'production' && authUrl.protocol !== 'https:') {
    fail('BETTER_AUTH_URL must use https in production.');
  }
  const qrSecretKey = Buffer.from(env.QR_SECRET_KEY, 'base64');
  if (env.NODE_ENV === 'production' && qrSecretKey.every((byte) => byte === qrSecretKey[0])) {
    fail('QR_SECRET_KEY must be random in production, not a placeholder or test key.');
  }
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
    fail('SMTP_USER and SMTP_PASSWORD must be set together.');
  }

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.API_DATABASE_URL,
    appOrigin: appUrl.origin,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
    authSecret: env.BETTER_AUTH_SECRET,
    authUrl: authUrl.origin,
    qrSecretKey: createSecretKey(qrSecretKey),
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
      ...(env.SMTP_PASSWORD ? { password: env.SMTP_PASSWORD } : {}),
    },
    emailFrom: env.EMAIL_FROM,
    authLimits: {
      codeRequestsPerIp: env.AUTH_CODE_REQUESTS_PER_10_MINUTES,
      signInsPerIp: env.AUTH_SIGN_INS_PER_10_MINUTES,
      codesPerEmail: env.AUTH_CODES_PER_EMAIL_PER_HOUR,
      codesPerEmailAndClient: env.AUTH_CODES_PER_EMAIL_AND_CLIENT_PER_HOUR,
    },
  };
}
