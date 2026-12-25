import type { ValidationIssue } from '@gym/shared';
import type { PipeTransform } from '@nestjs/common';
import { ApiBody, ApiParam, ApiQuery, ApiResponse, type ApiParamOptions } from '@nestjs/swagger';
import { z } from 'zod';
import { AppError } from '../errors/app-error';

type SchemaObject = NonNullable<
  Extract<Parameters<typeof ApiBody>[0], { schema?: unknown }>['schema']
>;

export class ZodValidationPipe<Schema extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: Schema) {}

  transform(value: unknown): z.output<Schema> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppError('VALIDATION_FAILED', 400, 'The request is not valid.', {
        issues: result.error.issues.map(toValidationIssue),
      });
    }
    return result.data;
  }
}

export function zodPipe<Schema extends z.ZodType>(schema: Schema): ZodValidationPipe<Schema> {
  return new ZodValidationPipe(schema);
}

function toValidationIssue(issue: z.core.$ZodIssue): ValidationIssue {
  return {
    path: issue.path.map((segment) => (typeof segment === 'symbol' ? String(segment) : segment)),
    code: issue.code,
    message: issue.message,
  };
}

export function toOpenApiSchema(schema: z.ZodType, io: 'input' | 'output'): SchemaObject {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io,
    unrepresentable: 'any',
  }) as SchemaObject;
}

export function ApiZodBody(schema: z.ZodType): MethodDecorator {
  return ApiBody({ schema: toOpenApiSchema(schema, 'input') });
}

export function ApiZodParam(name: string, schema: z.ZodType): MethodDecorator {
  return ApiParam({
    name,
    required: true,
    schema: toOpenApiSchema(schema, 'input') as Extract<
      ApiParamOptions,
      { schema?: unknown }
    >['schema'],
  });
}

export function ApiZodQuery(name: string, schema: z.ZodType, required = false): MethodDecorator {
  return ApiQuery({ name, required, schema: toOpenApiSchema(schema, 'input') });
}

export function ApiZodResponse(
  status: number,
  schema: z.ZodType,
  description: string,
): MethodDecorator {
  return ApiResponse({ status, description, schema: toOpenApiSchema(schema, 'output') });
}
