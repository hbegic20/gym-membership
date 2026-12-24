import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { startApp, testConfig } from './test-app';

describe('rate limiting without a trusted proxy', () => {
  it('limits by connection, so a forged X-Forwarded-For does not reset the count', async () => {
    const app = await startApp(testConfig({ RATE_LIMIT_PER_MINUTE: '2' }));
    try {
      const server = () => request(app.getHttpServer());
      await server()
        .post('/api/v1/test/plans')
        .set('X-Forwarded-For', '10.0.0.1')
        .send({})
        .expect(400);
      await server()
        .post('/api/v1/test/plans')
        .set('X-Forwarded-For', '10.0.0.2')
        .send({})
        .expect(400);
      const third = await server()
        .post('/api/v1/test/plans')
        .set('X-Forwarded-For', '10.0.0.3')
        .send({})
        .expect(429);

      expect(third.body.code).toBe('RATE_LIMITED');
      await server().get('/api/v1/health/ready').expect(200);
      await server().get('/api/v1/health/ready').expect(200);
      await server().get('/api/v1/health/ready').expect(429);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await server().get('/api/v1/health').expect(200);
      }
    } finally {
      await app.close();
    }
  });
});
