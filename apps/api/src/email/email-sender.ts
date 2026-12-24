import { createTransport, type Transporter } from 'nodemailer';
import type { SmtpConfig } from '../config/config';
import type { EmailMessage } from './emails';

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter;

  constructor(
    smtp: SmtpConfig,
    private readonly from: string,
    requireTls: boolean,
  ) {
    this.transport = createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      requireTLS: requireTls && !smtp.secure,
      ...(smtp.user && smtp.password ? { auth: { user: smtp.user, pass: smtp.password } } : {}),
    });
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}

export interface SmtpFailure {
  name: string;
  code?: string;
  responseCode?: number;
  command?: string;
}

export function smtpFailureSummary(error: unknown): SmtpFailure {
  if (!(error instanceof Error)) {
    return { name: typeof error };
  }
  const details = error as Error & { code?: unknown; responseCode?: unknown; command?: unknown };
  return {
    name: error.name,
    ...(typeof details.code === 'string' ? { code: details.code } : {}),
    ...(typeof details.responseCode === 'number' ? { responseCode: details.responseCode } : {}),
    ...(typeof details.command === 'string' ? { command: details.command } : {}),
  };
}
