import 'reflect-metadata';
import type { Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { toNodeHandler } from 'better-auth/node';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AUTH, AUTH_BASE_PATH, type Auth } from './auth/auth';
import { authRequestLogger, authRouteAllowlist, uniformSignInFailures } from './auth/auth-routes';
import type { AppConfig } from './config/config';
import type { EmailSender } from './email/email-sender';
import { clientIpMiddleware, originCheckMiddleware } from './http/request-guards';
import { requestIdMiddleware } from './logging/logger';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';
export const BODY_LIMIT = '100kb';

export interface CreateAppOptions {
  featureModules?: Type[];
  emailSender?: EmailSender;
}

export async function createApp(
  config: AppConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(
      config,
      options.featureModules,
      options.emailSender ? { emailSender: options.emailSender } : {},
    ),
    { bufferLogs: true, bodyParser: false },
  );
  app.useLogger(app.get(Logger));
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(requestIdMiddleware(config.trustProxy > 0));
  app.use(helmet());
  app.enableCors({
    origin: (origin, allow) => allow(null, origin === config.appOrigin),
    credentials: true,
  });
  app.use(originCheckMiddleware(config.appOrigin));
  app.use(clientIpMiddleware());
  app
    .getHttpAdapter()
    .getInstance()
    .all(
      `${AUTH_BASE_PATH}/{*path}`,
      authRequestLogger(AUTH_BASE_PATH),
      authRouteAllowlist(AUTH_BASE_PATH),
      uniformSignInFailures(AUTH_BASE_PATH),
      toNodeHandler(app.get<Auth>(AUTH)),
    );
  app.useBodyParser('json', { limit: BODY_LIMIT });
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();

  if (config.nodeEnv === 'development') {
    SwaggerModule.setup(DOCS_PATH, app, buildOpenApiDocument(app));
  }
  return app;
}

export function buildOpenApiDocument(app: NestExpressApplication): OpenAPIObject {
  const document = new DocumentBuilder()
    .setTitle('gym-membership API')
    .setDescription(
      'Membership, payments and check-in. Money is integer feninga, timestamps are UTC with Z, calendar dates are YYYY-MM-DD.',
    )
    .setVersion('1')
    .addCookieAuth('session')
    .build();
  return SwaggerModule.createDocument(app, document);
}
