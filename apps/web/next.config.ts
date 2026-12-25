import { existsSync } from 'node:fs';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const localEnvFile = new URL('../../.env', import.meta.url);
if (process.env.NODE_ENV !== 'production' && existsSync(localEnvFile)) {
  process.loadEnvFile(localEnvFile);
}

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const config: NextConfig = {
  transpilePackages: ['@gym/ui', '@gym/shared'],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default withNextIntl(config);
