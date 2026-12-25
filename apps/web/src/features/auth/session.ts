import type { Me } from '@gym/shared';
import { redirect } from 'next/navigation';
import { serverApi } from '@/lib/api/server';
import { mayEnter, ROLE_HOME, type Area } from './areas';

export async function getMe(): Promise<Me | null> {
  const api = await serverApi();
  const { data, response } = await api.GET('/api/v1/me');
  if (response.status === 401) {
    return null;
  }
  if (!data) {
    throw new Error(`Loading the signed-in user failed with ${response.status}.`);
  }
  return data;
}

export async function requireArea(area: Area): Promise<Me> {
  const me = await getMe();
  if (!me) {
    redirect('/login');
  }
  if (!mayEnter(area, me.user.role)) {
    redirect(ROLE_HOME[me.user.role]);
  }
  return me;
}
