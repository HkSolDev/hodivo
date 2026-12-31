import type { Metadata } from 'next';
import Link from 'next/link';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { RoleProgressNote } from '@/components/corporate/prepare/role-progress';
import { Icon } from '@/components/corporate/shared/icons';
import { readRoles } from '@/lib/corporate/api';
import { label } from '@/lib/corporate/format';
import type { PageParams } from '@/lib/corporate/list-query';
import { plural } from '@/lib/corporate/prepare';
import type { CorporateRoleSummary } from '@/lib/corporate/types';
import { idFromRoleSlug } from '@/src/lib/corporate-jobs/role-slug';

type Props = { searchParams: Promise<PageParams> };

const readQuery = (params: PageParams) => {
  const value = params.q;
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? '').trim();
};

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const q = readQuery(await searchParams);
  return publicPageMetadata({
    title: 'Job Interview Preparation by Role',
    description:
      'Interview coming up? Pick your role, follow free stages with videos and reading, and track your progress.',
    pathname: '/corporate/prepare',
    origin: process.env.SITE_URL,
    robots: q ? { index: false, follow: true } : undefined,
  });
}

export default async function CorporatePreparePage({ searchParams }: Props) {
  const q = readQuery(await searchParams);
  const data = await readRoles();
  if (!data) throw new Error('Corporate roles unavailable');

  const needle = q.toLowerCase();
  const filtered = needle
    ? data.roles.filter((role) => role.name.toLowerCase().includes(needle))
    : data.roles;

  const groups = new Map<string, CorporateRoleSummary[]>();
  for (const role of filtered) {
    const existing = groups.get(role.field);
    if (existing) existing.push(role);
    else groups.set(role.field, [role]);
  }

  return (
    <div className="corp-page corp-prep-page">
      <header className="corp-page-header">
        <h1>Prepare for a role</h1>
        {data.roles.length > 0 && (
          <p className="corp-subtitle">
            Interview next week and not sure where to start? There{' '}
            {data.roles.length === 1 ? 'is' : 'are'} step-by-step{' '}
            {data.roles.length === 1 ? 'path' : 'paths'} for{' '}
            {plural(data.roles.length, 'role')} here, for students and job
            seekers who want to know what to learn first. Open a role to go
            through its stages, which can include videos, reading links and
            questions to check yourself. Tick each stage as you finish it; sign
            in if you want your progress on all your devices.
          </p>
        )}
      </header>

      <form
        key={q}
        method="get"
        action="/corporate/prepare"
        className="corp-prep-search"
        role="search"
      >
        <button
          type="submit"
          className="corp-prep-search-btn"
          aria-label="Search roles"
        >
          <Icon name="search" size={18} />
        </button>
        <input
          type="search"
          name="q"
          defaultValue={q}
          maxLength={100}
          placeholder="Search roles"
          aria-label="Search roles"
        />
        {q && (
          <Link
            href="/corporate/prepare"
            className="corp-prep-search-clear"
            aria-label="Clear search"
          >
            <Icon name="close" size={16} />
          </Link>
        )}
      </form>

      {groups.size === 0 ? (
        <section className="corp-card corp-empty">
          <h2>{q ? 'No matching roles' : 'No role paths yet'}</h2>
          <p className="corp-muted">
            {q
              ? `No roles match “${q}”. Try another role name.`
              : 'Learning paths will appear here once they are published.'}
          </p>
          {q && (
            <Link
              href="/corporate/prepare"
              className="corp-button corp-button-quiet"
            >
              Show all roles
            </Link>
          )}
        </section>
      ) : (
        <div className="corp-prep-groups">
          {[...groups.entries()].map(([field, roles]) => (
            <section
              key={field}
              className="corp-prep-group"
              aria-labelledby={`field-${field}`}
            >
              <h2 id={`field-${field}`}>{label(field)}</h2>
              <ul className="corp-prep-role-grid">
                {roles.map((role) => (
                  <li key={role.slug}>
                    <Link
                      href={`/corporate/prepare/${role.slug}`}
                      className="corp-prep-role-row"
                    >
                      <span className="corp-prep-role-name">{role.name}</span>
                      <span className="corp-prep-role-meta">
                        {plural(role.stages, 'stage')} ·{' '}
                        {plural(role.jobs, 'job')}
                        <RoleProgressNote
                          roleId={idFromRoleSlug(role.slug) ?? role.slug}
                        />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
