import { describe, expect, it } from 'vitest';
import { smtpFailureSummary } from './email-sender';

describe('smtpFailureSummary', () => {
  it('keeps the SMTP codes and drops the message, which often contains the address', () => {
    const error = Object.assign(new Error('550 <ana@example.com>: Recipient address rejected'), {
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT TO',
      response: '550 <ana@example.com>: Recipient address rejected',
    });

    const summary = smtpFailureSummary(error);

    expect(summary).toEqual({
      name: 'Error',
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT TO',
    });
    expect(JSON.stringify(summary)).not.toContain('ana@example.com');
  });
});
