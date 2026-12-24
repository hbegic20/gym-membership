import { z } from 'zod';

export const APP_CONFIG = Symbol('APP_CONFIG');

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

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
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  appOrigin: string;
  logLevel: (typeof LOG_LEVELS)[number];
  trustProxy: number;
  rateLimitPerMinute: number;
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
  if (env.NODE_ENV === 'production' && appUrl.protocol !== 'https:') {
    fail('APP_URL must use https in production.');
  }

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.API_DATABASE_URL,
    appOrigin: appUrl.origin,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
  };
}
