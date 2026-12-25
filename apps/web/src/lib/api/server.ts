import { cookies } from 'next/headers';
import createClient from 'openapi-fetch';
import { serverEnv } from '../server-env';
import type { paths } from './schema';

export async function serverApi() {
  const cookie = (await cookies()).toString();
  return createClient<paths>({
    baseUrl: serverEnv().apiUrl,
    headers: cookie ? { cookie } : {},
    cache: 'no-store',
  });
}
