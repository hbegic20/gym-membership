import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderTokensCss } from './render-tokens.ts';
import { readDesignTokens, TOKENS_CSS } from './source.ts';

describe('design tokens', () => {
  const tokens = readDesignTokens();
  const css = renderTokensCss(tokens);

  it('matches the committed tokens.css, so tokens.json stays the only source', () => {
    expect(readFileSync(TOKENS_CSS, 'utf8')).toBe(css);
  });

  it('gives every colour a light and a dark value and a Tailwind colour', () => {
    for (const token of tokens.color.tokens) {
      expect(css).toContain(`--${token.name}: ${token.value.light};`);
      expect(css).toContain(`--${token.name}: ${token.value.dark};`);
      expect(css).toContain(`--color-${token.name}: var(--${token.name});`);
    }
  });

  it('keeps the 4 px spacing scale so p-4 is space-4', () => {
    expect(css).toContain('--spacing: 4px;');
  });

  it('refuses a spacing token that breaks the 4 px scale', () => {
    const broken = {
      ...tokens,
      spacing: { tokens: [{ name: 'space-3', value: '13px' }] },
    };

    expect(() => renderTokensCss(broken)).toThrow('space-3');
  });
});
