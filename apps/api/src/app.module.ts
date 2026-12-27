import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import { AuditLog } from './audit/audit-log';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule, type AuthModuleOptions } from './auth/auth.module';
import { PairedDevices } from './auth/paired-devices';
import { APP_CONFIG, type AppConfig } from './config/config';
import { RequestContext } from './context/request-context';
import { QrSecretCipher } from './crypto/qr-secret-cipher';
import { DatabaseModule } from './database/database.module';
import { ErrorFilter } from './errors/error.filter';
import { HealthController } from './health/health.controller';
import { loggerOptions } from './logging/logger';
import { CheckinsModule } from './modules/checkins/checkins.module';
import { CredentialsModule } from './modules/credentials/credentials.module';
import { DevicesModule } from './modules/devices/devices.module';
import { MeModule } from './modules/me/me.module';
import { MembersModule } from './modules/members/members.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PlansModule } from './modules/plans/plans.module';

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
        CheckinsModule,
        CredentialsModule,
        DevicesModule,
        MeModule,
        MembersModule,
        PaymentsModule,
        PlansModule,
        ...featureModules,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        RequestContext,
        AuditLog,
        PairedDevices,
        {
          provide: QrSecretCipher,
          useFactory: (appConfig: AppConfig) => new QrSecretCipher(appConfig.qrSecretKey),
          inject: [APP_CONFIG],
        },
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [APP_CONFIG, RequestContext, AuditLog, QrSecretCipher],
    };
  }
}
