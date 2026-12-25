import base from '@gym/config/eslint/base';
import web from '@gym/config/eslint/web';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(base, web, {
  languageOptions: { globals: { ...globals.browser } },
});
