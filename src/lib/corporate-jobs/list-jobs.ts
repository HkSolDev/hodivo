// The jobs page. One card per company and title, listing its cities.
import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { cardSelect, toCard } from './job-card.js';
import { MAX_PAGE, type JobQuery } from './parse-job-query.js';
import { roleSlug } from './role-slug.js';
import { toSharedCard } from './shared-card.js';
import { jobIdsWithSkill } from './skill-search.js';
import { visibleWhere } from './visible-where.js';

const PAGE_SIZE = 20;

function jobWhere(
  query: JobQuery,
  now: Date,
  skillMatchIds: string[] = [],
): Prisma.CorporateJobWhereInput {
  const contains = (value: string) => ({
    contains: value,
    mode: 'insensitive' as const,
  });
  const all: Prisma.CorporateJobWhereInput[] = [visibleWhere(now)];
  if (query.q) {
    all.push({
      OR: [
        { title: contains(query.q) },
        { employerTitle: contains(query.q) },
        { company: { name: contains(query.q) } },
        { role: { name: contains(query.q) } },
        { id: { in: skillMatchIds } },
      ],
    });
  }
  if (query.field) all.push({ field: query.field });
  if (query.country) all.push({ countryCode: query.country });
  if (query.city) {
    all.push({ city: { equals: query.city, mode: 'insensitive' } });
  }
  if (query.roleId) all.push({ roleId: query.roleId });
  if (query.workModes) {
    const any: Prisma.CorporateJobWhereInput[] = [
      { workMode: { in: query.workModes } },
    ];
    // A stated remote scope means remote work is possible, whatever the mode.
    if (query.workModes.includes('REMOTE')) {
      any.push({ remoteScope: { not: null } });
    }
    all.push({ OR: any });
  }
  // A job that states no type is left out only once a type is chosen.
  if (query.types) all.push({ employmentType: { in: query.types } });
  if (query.visa) all.push({ visaSponsorship: true });
  if (query.experience !== undefined) {
    // A job that states no experience is kept: it may well be open to them.
    all.push({
      OR: [
        { experienceMinYears: null },
        { experienceMinYears: { lte: query.experience } },
      ],
    });
  }
  if (query.days) {
    const since = new Date(now.getTime() - query.days * 86_400_000);
    all.push({ publishedAt: { gte: since } });
  }
  return { AND: all };
}

export async function listJobs(
  db: PrismaClient,
  query: JobQuery,
  now = new Date(),
) {
  const skillMatchIds = query.q ? await jobIdsWithSkill(db, query.q) : [];
  const where = jobWhere(query, now, skillMatchIds);
  // ponytail: groups every match to count the cards. With tens of thousands of
  // live jobs, keep a card key column and count in SQL.
  const groups = await db.corporateJob.groupBy({
    by: ['companyId', 'title'],
    where,
    _max: { publishedAt: true },
    orderBy: [
      { _max: { publishedAt: 'desc' } },
      { title: 'asc' },
      // Two companies can tie on both; without this, pages can repeat a card.
      { companyId: 'asc' },
    ],
  });
  const start = (query.page - 1) * PAGE_SIZE;
  const page = groups.slice(start, start + PAGE_SIZE);
  const rows = page.length
    ? await db.corporateJob.findMany({
        where: {
          AND: [
            where,
            {
              OR: page.map(({ companyId, title }) => ({ companyId, title })),
            },
          ],
        },
        select: { ...cardSelect, companyId: true, indexable: true },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      })
    : [];

  const data = page.flatMap(({ companyId, title }) => {
    const same = rows.filter(
      (row) => row.companyId === companyId && row.title === title,
    );
    // A job can leave between the two reads; its card is then dropped.
    if (!same.length) return [];
    const { companyId: _internal, indexable: _each, ...first } = same[0];
    return {
      ...toSharedCard(toCard(first), same.map(toCard)),
      // Each city's own date: the sitemap needs it, and the card holds only one.
      places: same.map(
        ({ slug, city, countryCode, indexable, publishedAt }) => ({
          slug,
          city,
          countryCode,
          indexable,
          publishedAt,
        }),
      ),
    };
  });
  return {
    data,
    pagination: {
      page: query.page,
      pageSize: PAGE_SIZE,
      totalItems: groups.length,
      totalPages: Math.min(Math.ceil(groups.length / PAGE_SIZE), MAX_PAGE),
    },
  };
}

// The choices the filter row offers: only what would return something.
export async function listFilters(db: PrismaClient, now = new Date()) {
  const where = visibleWhere(now);
  const [fields, places, roles] = await Promise.all([
    db.corporateJob.groupBy({
      by: ['field'],
      where,
      _count: { _all: true },
      orderBy: { field: 'asc' },
    }),
    db.corporateJob.groupBy({
      by: ['countryCode', 'city'],
      where: { AND: [where, { countryCode: { not: null } }] },
      _count: { _all: true },
      orderBy: [{ countryCode: 'asc' }, { city: 'asc' }],
    }),
    db.corporateRole.findMany({
      where: { jobs: { some: where } },
      select: {
        id: true,
        name: true,
        _count: { select: { jobs: { where } } },
      },
      orderBy: { name: 'asc' },
    }),
  ]);
  return {
    roles: roles.map((role) => ({
      slug: roleSlug(role),
      name: role.name,
      jobs: role._count.jobs,
    })),
    fields: fields.map((row) => ({ field: row.field, jobs: row._count._all })),
    places: places.map((row) => ({
      countryCode: row.countryCode,
      city: row.city,
      jobs: row._count._all,
    })),
  };
}
