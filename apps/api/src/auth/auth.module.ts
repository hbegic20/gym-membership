import type { Database } from '@gym/db';
import { Global, Logger, Module, type DynamicModule } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { DATABASE } from '../database/database.module';
import {
  EMAIL_SENDER,
  SmtpEmailSender,
  smtpFailureSummary,
  type EmailSender,
} from '../email/email-sender';
import { AUTH, createAuth, type Auth } from './auth';

export interface AuthModuleOptions {
  emailSender?: EmailSender;
}

@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions = {}): DynamicModule {
    const logger = new Logger('Auth');
    return {
      module: AuthModule,
      providers: [
        options.emailSender
          ? { provide: EMAIL_SENDER, useValue: options.emailSender }
          : {
              provide: EMAIL_SENDER,
              useFactory: (config: AppConfig): EmailSender =>
                new SmtpEmailSender(config.smtp, config.emailFrom, config.nodeEnv === 'production'),
              inject: [APP_CONFIG],
            },
        {
          provide: AUTH,
          useFactory: (db: Database, config: AppConfig, emailSender: EmailSender): Auth =>
            createAuth({
              db,
              config,
              emailSender,
              onEmailFailure: (error) =>
                logger.error({ error: smtpFailureSummary(error) }, 'Sign-in code email failed'),
            }),
          inject: [DATABASE, APP_CONFIG, EMAIL_SENDER],
        },
      ],
      exports: [AUTH, EMAIL_SENDER],
    };
  }
}
