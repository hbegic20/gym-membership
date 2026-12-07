import { defineConfig } from 'eslint/config';

export default defineConfig({
  rules: {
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
});
