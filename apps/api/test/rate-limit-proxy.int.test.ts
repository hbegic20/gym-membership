import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { startApp, testConfig } from './test-app';

describe('rate limiting behind one trusted proxy', () => {
  it('counts each client address the proxy reports separately', async () => {
    const app = await startApp(testConfig({ RATE_LIMIT_PER_MINUTE: '2', TRUST_PROXY: '1' }));
    try {
      const from = (address: string) =>
        request(app.getHttpServer())
          .post('/api/v1/test/plans')
          .set('X-Forwarded-For', address)
          .send({});
      await from('203.0.113.10').expect(400);
      await from('203.0.113.10').expect(400);
      await from('203.0.113.10').expect(429);

      await from('203.0.113.20').expect(400);
    } finally {
      await app.close();
    }
  });

  it('keeps the request id the proxy sends', async () => {
    const app = await startApp(testConfig({ TRUST_PROXY: '1' }));
    try {
      const response = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('x-request-id', 'trace-abcdef12');

      expect(response.headers['x-request-id']).toBe('trace-abcdef12');
    } finally {
      await app.close();
    }
  });
});
