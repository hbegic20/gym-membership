import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_LIMIT } from '../src/app';
import { APP_URL, startApp, testConfig } from './test-app';

let app: NestExpressApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await startApp(testConfig());
});

afterAll(async () => {
  await app.close();
});

describe('health', () => {
  it('reports the process as alive', async () => {
    const response = await http().get('/api/v1/health').expect(200);

    expect(response.body).toEqual({ status: 'ok' });
  });

  it('reports ready when the database answers', async () => {
    const response = await http().get('/api/v1/health/ready').expect(200);

    expect(response.body).toEqual({ status: 'ok', database: 'up' });
  });
});

describe('security headers', () => {
  it('sends helmet headers and hides the framework', async () => {
    const response = await http().get('/api/v1/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('allows the web app origin with credentials', async () => {
    const response = await http().get('/api/v1/health').set('Origin', APP_URL);

    expect(response.headers['access-control-allow-origin']).toBe(APP_URL);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('answers a CORS preflight from the web app only', async () => {
    const allowed = await http()
      .options('/api/v1/test/plans')
      .set('Origin', APP_URL)
      .set('Access-Control-Request-Method', 'POST');
    const denied = await http()
      .options('/api/v1/test/plans')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');

    expect(allowed.headers['access-control-allow-origin']).toBe(APP_URL);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not allow other origins', async () => {
    const response = await http().get('/api/v1/health').set('Origin', 'https://evil.example');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('request ids', () => {
  it('returns the same id in the header and in an error body', async () => {
    const response = await http().get('/api/v1/nope').expect(404);

    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      message: 'Not found.',
      requestId: response.headers['x-request-id'],
    });
  });

  it('ignores an incoming request id when no proxy is trusted', async () => {
    const response = await http().get('/api/v1/health').set('x-request-id', 'trace-abcdef12');

    expect(response.headers['x-request-id']).not.toBe('trace-abcdef12');
  });
});

describe('validation', () => {
  const plan = { name: '  Monthly ', priceFeninga: 5000, type: 'days', length: 30 };

  it('passes the cleaned body to the controller', async () => {
    const response = await http().post('/api/v1/test/plans').send(plan).expect(201);

    expect(response.body).toEqual({
      name: 'Monthly',
      priceFeninga: 5000,
      type: 'days',
      length: 30,
    });
  });

  it('answers 400 with every problem field', async () => {
    const response = await http()
      .post('/api/v1/test/plans')
      .send({ ...plan, name: '', priceFeninga: 49.99 })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.body.details.issues.map((issue: { path: string[] }) => issue.path)).toEqual([
      ['name'],
      ['priceFeninga'],
    ]);
  });

  it('rejects a body that tries to choose the gym', async () => {
    const response = await http()
      .post('/api/v1/test/plans')
      .send({ ...plan, orgId: '019b1a2c-3d4e-7f00-8a00-000000000001' })
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers 400 to malformed JSON', async () => {
    const response = await http()
      .post('/api/v1/test/plans')
      .set('Content-Type', 'application/json')
      .send('{"name": "Monthly",')
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers 415 to an unsupported content encoding instead of an internal error', async () => {
    const response = await http()
      .post('/api/v1/test/plans')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'snappy')
      .send('{}')
      .expect(415);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it(`refuses a body over ${BODY_LIMIT}`, async () => {
    const response = await http()
      .post('/api/v1/test/plans')
      .send({ ...plan, name: 'x'.repeat(110_000) })
      .expect(413);

    expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('request context', () => {
  it('fails closed when a route reads the gym before a guard set it', async () => {
    const response = await http().get('/api/v1/test/context').expect(500);

    expect(response.body).toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side.',
    });
  });
});

describe('database errors', () => {
  it('turns a bad value into a 400', async () => {
    const response = await http().get('/api/v1/test/bad-uuid').expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('runs as gym_app, which cannot delete payments, and leaks nothing about it', async () => {
    const response = await http().get('/api/v1/test/delete-payments').expect(500);

    expect(response.body.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(response.body)).not.toMatch(/permission|payments|delete/i);
  });
});
