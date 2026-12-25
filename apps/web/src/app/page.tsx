import { redirect } from 'next/navigation';
import { ROLE_HOME } from '@/features/auth/areas';
import { getMe } from '@/features/auth/session';

export default async function Home() {
  const me = await getMe();
  redirect(me ? ROLE_HOME[me.user.role] : '/login');
}
