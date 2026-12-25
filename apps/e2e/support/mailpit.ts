const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const CODE = /\b(\d{6})\b/;

interface MailpitSummary {
  ID: string;
}

async function messageIdsTo(email: string): Promise<string[]> {
  const query = encodeURIComponent(`to:"${email}"`);
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}&limit=20`);
  const { messages } = (await response.json()) as { messages: MailpitSummary[] };
  return messages.map((message) => message.ID);
}

export async function nextCodeTo(email: string, send: () => Promise<void>, timeoutMs = 15_000) {
  const before = new Set(await messageIdsTo(email));
  await send();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const fresh = (await messageIdsTo(email)).find((id) => !before.has(id));
    if (fresh) {
      const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${fresh}`)).json()) as {
        Text: string;
      };
      const code = CODE.exec(message.Text)?.[1];
      if (code) {
        return code;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No new sign-in code reached ${email} in Mailpit.`);
}
