import { z } from 'zod';

const serverEnvSchema = z.object({
  API_URL: z.url({ protocol: /^https?$/ }),
});

export interface ServerEnv {
  apiUrl: string;
}

export function serverEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error('API_URL is not set to the API base URL. See .env.example.');
  }
  return { apiUrl: parsed.data.API_URL.replace(/\/+$/, '') };
}
