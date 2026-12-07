import { defineConfig } from 'eslint/config';
import base from '@gym/config/eslint/base';
import web from '@gym/config/eslint/web';

export default defineConfig(base, { files: ['apps/web/**'], extends: [web] });
