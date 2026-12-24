import request from 'supertest';
import { describe, it } from 'vitest';
import { startApp, testConfig } from './test-app';

describe('production mode', () => {
  it('does not serve the API docs', async () => {
    const app = await startApp(
      testConfig({ NODE_ENV: 'production', APP_URL: 'https://app.gym.example' }),
    );
    try {
      await request(app.getHttpServer()).get('/api/docs').expect(404);
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    } finally {
      await app.close();
    }
  });
});
