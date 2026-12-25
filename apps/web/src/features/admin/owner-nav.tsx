import type { UserRole } from '@gym/shared';
import { getTranslations } from 'next-intl/server';
import { NavLink } from './nav-link';
import { sectionsFor } from './sections';

export async function OwnerNav({ role }: { role: UserRole }) {
  const t = await getTranslations('admin.nav');
  return (
    <nav aria-label={t('label')}>
      <ul className="flex gap-1 overflow-x-auto px-4 py-2 md:flex-col md:overflow-visible md:p-0">
        {sectionsFor(role).map((section) => (
          <li key={section.key}>
            <NavLink href={section.href} exact={section.exact}>
              {t(section.key)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
