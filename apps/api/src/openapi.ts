import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument, createApp } from './app';
import { loadConfig } from './config/config';

const config = loadConfig({
  NODE_ENV: 'test',
  API_DATABASE_URL: 'postgresql://openapi@localhost:1/not-connected',
  APP_URL: 'http://localhost:3000',
  LOG_LEVEL: 'silent',
  BETTER_AUTH_SECRET: 'openapi-generation-secret-not-used-anywhere',
  BETTER_AUTH_URL: 'http://localhost:4000',
  QR_SECRET_KEY: Buffer.alloc(32).toString('base64'),
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Gym <no-reply@example.com>',
});
const app = await createApp(config);
await app.init();
const document = buildOpenApiDocument(app);
const target = new URL('../openapi.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
await app.close();
console.log(`Wrote ${fileURLToPath(target)} (${Object.keys(document.paths).length} paths).`);
