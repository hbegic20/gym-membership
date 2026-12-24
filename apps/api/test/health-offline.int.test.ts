import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { startApp, testConfig } from './test-app';

describe('health when the database is down', () => {
  it('reports unavailable', async () => {
    const app = await startApp(
      testConfig({ API_DATABASE_URL: 'postgresql://nobody:x@127.0.0.1:1/none' }),
    );
    try {
      const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);

      expect(response.body).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    } finally {
      await app.close();
    }
  });
});
