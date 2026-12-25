import base from '@gym/config/eslint/base';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(base, {
  languageOptions: { globals: { ...globals.browser } },
});
