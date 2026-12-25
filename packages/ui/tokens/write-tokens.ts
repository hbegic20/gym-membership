import { writeFileSync } from 'node:fs';
import { renderTokensCss } from './render-tokens.ts';
import { readDesignTokens, TOKENS_CSS } from './source.ts';

writeFileSync(TOKENS_CSS, renderTokensCss(readDesignTokens()));
