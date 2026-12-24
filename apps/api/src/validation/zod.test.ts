import { createPlanSchema, recordPaymentSchema } from '@gym/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../errors/app-error';
import { toOpenApiSchema, zodPipe } from './zod';

describe('ZodValidationPipe', () => {
  it('returns the parsed and cleaned value', () => {
    const plan = zodPipe(createPlanSchema).transform({
      name: '  Monthly ',
      priceFeninga: 5000,
      type: 'days',
      length: 30,
    });

    expect(plan).toEqual({ name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30 });
  });

  it('throws VALIDATION_FAILED with the path and code of each problem', () => {
    expect.assertions(3);
    const attempt = () =>
      zodPipe(createPlanSchema).transform({
        name: '',
        priceFeninga: 49.99,
        type: 'days',
        length: 30,
      });

    expect(attempt).toThrow(AppError);
    try {
      attempt();
    } catch (error) {
      expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
      const issues = (error as AppError & { details: { issues: { path: unknown[] }[] } }).details
        .issues;
      expect(issues.map((issue) => issue.path)).toEqual([['name'], ['priceFeninga']]);
    }
  });

  it('rejects a body that tries to set server-owned fields', () => {
    expect(() =>
      zodPipe(recordPaymentSchema).transform({
        memberId: '019b1a2c-3d4e-7f00-8a00-000000000001',
        planId: '019b1a2c-3d4e-7f00-8a00-000000000002',
        amountFeninga: 5000,
        method: 'cash',
        idempotencyKey: 'key-12345',
        orgId: '019b1a2c-3d4e-7f00-8a00-000000000003',
      }),
    ).toThrow(AppError);
  });

  it('never copies the rejected input into the error', () => {
    expect.assertions(1);
    try {
      zodPipe(createPlanSchema).transform({ name: 'secret-value', priceFeninga: 'secret-price' });
    } catch (error) {
      expect(JSON.stringify((error as AppError).details)).not.toContain('secret');
    }
  });
});

describe('toOpenApiSchema', () => {
  it('describes a shared schema for the API docs', () => {
    const schema = toOpenApiSchema(createPlanSchema, 'input') as {
      type: string;
      required: string[];
      additionalProperties: boolean;
    };

    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(['name', 'priceFeninga', 'type', 'length']);
    expect(schema.additionalProperties).toBe(false);
  });
});
