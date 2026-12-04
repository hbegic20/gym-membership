import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/coverage/**',
      '**/migrations/**',
      'apps/web/src/lib/api/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@gym/*/**', '!@gym/config/**'],
              message: 'Import a @gym package only from its index (e.g. "@gym/shared").',
            },
            {
              group: ['@gym/db'],
              message: 'apps/web never imports @gym/db; use the generated API client.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/**', 'apps/worker/**', 'apps/mcp/**', 'packages/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@gym/*/**', '!@gym/config/**'],
              message: 'Import a @gym package only from its index (e.g. "@gym/shared").',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
