import 'reflect-metadata';
import {
  PATH_METADATA,
  RESPONSE_PASSTHROUGH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/internal';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApiDocument, createApp } from '../src/app';
import { ACCESS_RULE } from '../src/auth/access';
import { ZodValidationPipe } from '../src/validation/zod';
import { testConfig } from './test-app';

interface RouteArgument {
  pipes?: unknown[];
}

interface Route {
  name: string;
  hasAccessRule: boolean;
  unvalidatedArguments: string[];
}

const VALIDATED_INPUTS = new Set<string>([
  String(RouteParamtypes.BODY),
  String(RouteParamtypes.QUERY),
  String(RouteParamtypes.PARAM),
]);

let app: NestExpressApplication;

function routesOf(application: NestExpressApplication): Route[] {
  const reflector = application.get(Reflector);
  const modules = [...application.get(ModulesContainer).values()];
  return modules.flatMap((module) =>
    [...module.controllers.values()].flatMap(({ metatype }) => {
      if (!metatype) {
        return [];
      }
      const prototype = metatype.prototype as Record<string, unknown>;
      return new MetadataScanner()
        .getAllMethodNames(prototype)
        .filter((method) => {
          const handler = prototype[method];
          return typeof handler === 'function' && Reflect.hasMetadata(PATH_METADATA, handler);
        })
        .map((method) => {
          const handler = prototype[method] as () => unknown;
          const passthrough =
            Reflect.getMetadata(RESPONSE_PASSTHROUGH_METADATA, metatype, method) === true;
          const routeArguments = (Reflect.getMetadata(ROUTE_ARGS_METADATA, metatype, method) ??
            {}) as Record<string, RouteArgument>;
          return {
            name: `${metatype.name}.${method}`,
            hasAccessRule:
              reflector.getAllAndOverride(ACCESS_RULE, [handler, metatype]) !== undefined,
            unvalidatedArguments: Object.entries(routeArguments)
              .filter(([key, argument]) => {
                const type = key.split(':')[0] ?? '';
                const hasZodPipe = (argument.pipes ?? []).some(
                  (pipe) => pipe instanceof ZodValidationPipe,
                );
                const isPassthroughResponse =
                  type === String(RouteParamtypes.RESPONSE) && passthrough;
                return !((VALIDATED_INPUTS.has(type) && hasZodPipe) || isPassthroughResponse);
              })
              .map(([key]) => key),
          };
        });
    }),
  );
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
});

afterAll(async () => {
  await app.close();
});

describe('every route of the app', () => {
  it('is found by the check, so the check is not empty', () => {
    expect(routesOf(app).map((route) => route.name)).toEqual(
      expect.arrayContaining([
        'PlansController.create',
        'MeController.get',
        'HealthController.live',
      ]),
    );
  });

  it('declares who may call it', () => {
    const undeclared = routesOf(app).filter((route) => !route.hasAccessRule);

    expect(undeclared.map((route) => route.name)).toEqual([]);
  });

  it('declares every path parameter in the OpenAPI document, so the web client can send it', () => {
    const document = buildOpenApiDocument(app);
    const undeclared = Object.entries(document.paths).flatMap(([path, operations]) => {
      const placeholders = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
      return Object.entries(operations as Record<string, { parameters?: unknown[] }>).flatMap(
        ([method, operation]) => {
          const declared = new Set(
            (operation.parameters ?? [])
              .map((parameter) => parameter as { in?: string; name?: string })
              .filter((parameter) => parameter.in === 'path')
              .map((parameter) => parameter.name),
          );
          return placeholders
            .filter((name) => !declared.has(name))
            .map((name) => `${method.toUpperCase()} ${path} {${name}}`);
        },
      );
    });

    expect(undeclared).toEqual([]);
  });

  it('takes request input only as a body, query or param validated with a Zod schema, and the response only as passthrough', () => {
    const unvalidated = routesOf(app).filter((route) => route.unvalidatedArguments.length > 0);

    expect(unvalidated.map((route) => [route.name, route.unvalidatedArguments])).toEqual([]);
  });
});
