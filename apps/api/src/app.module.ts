import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule, type AuthModuleOptions } from './auth/auth.module';
import { APP_CONFIG, type AppConfig } from './config/config';
import { RequestContext } from './context/request-context';
import { DatabaseModule } from './database/database.module';
import { ErrorFilter } from './errors/error.filter';
import { HealthController } from './health/health.controller';
import { loggerOptions } from './logging/logger';
import { MeModule } from './me/me.controller';

@Module({})
export class AppModule {
  static forRoot(
    config: AppConfig,
    featureModules: Type[] = [],
    authOptions: AuthModuleOptions = {},
  ): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        LoggerModule.forRoot(loggerOptions(config)),
        ClsModule.forRoot({
          global: true,
          middleware: {
            mount: true,
            generateId: true,
            idGenerator: (request: Request & { id?: string }) => request.id ?? '',
          },
        }),
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: config.rateLimitPerMinute }],
        }),
        DatabaseModule,
        AuthModule.forRoot(authOptions),
        MeModule,
        ...featureModules,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        RequestContext,
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [APP_CONFIG, RequestContext],
    };
  }
}
