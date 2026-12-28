import type { EmailSender } from '../src/email/email-sender';
import type { EmailMessage } from '../src/email/emails';

export class FakeEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }

  async codeFor(email: string, timeoutMs = 2000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const message = [...this.sent].reverse().find((candidate) => candidate.to === email);
      const code = message?.text.match(/\b(\d{6})\b/)?.[1];
      if (code) {
        return code;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`No sign-in code was sent to ${email}`);
  }

  async messagesTo(email: string, count: number, timeoutMs = 2000): Promise<EmailMessage[]> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const messages = this.sent.filter((candidate) => candidate.to === email);
      if (messages.length >= count || Date.now() >= deadline) {
        return messages;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  clear(): void {
    this.sent.length = 0;
  }
}
