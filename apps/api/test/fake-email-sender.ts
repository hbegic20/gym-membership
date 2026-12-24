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

  clear(): void {
    this.sent.length = 0;
  }
}
