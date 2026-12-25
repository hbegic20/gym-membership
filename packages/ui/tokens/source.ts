import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DesignTokens } from './render-tokens.ts';

export const TOKENS_JSON = join(import.meta.dirname, '../../../docs/design-system/tokens.json');
export const TOKENS_CSS = join(import.meta.dirname, '../src/tokens.css');

export function readDesignTokens(): DesignTokens {
  return JSON.parse(readFileSync(TOKENS_JSON, 'utf8')) as DesignTokens;
}
