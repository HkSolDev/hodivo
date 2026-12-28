import type {
  GovernmentPrepTrack,
  PrismaClient,
} from '../../generated/prisma/index.js';
import { activeApplicationWhere } from './application-deadline.js';
import { publicFields } from './public-jobs.js';
import { publicJobPresentation } from './public-job-presentation.js';

// Notices list branches in many ways ("Mechanical (80), Electrical (30)"), so
// look for the branch word itself, not a fixed phrase. What follows "experience"
// is about past work, not the degree. Missing a job is better than a wrong one.
export function namesBranch(text: string, branch: string) {
  const qualification = text.split(/\bexperience\b/i)[0];
  if (
    new RegExp(`\\bITI\\b[^,;]{0,20}\\b${branch}\\b`, 'i').test(qualification)
  )
    return false;
  return new RegExp(
    `\\b${branch}\\b(?!(\\s+engineering)?\\s+(department|wing|works|safety)\\b)`,
    'i',
  ).test(qualification);
}

// Automatic on purpose: a hand-kept job list goes stale as soon as jobs close.
// The label claims only the degree. A GATE score claim needs notice evidence.
export async function matchingPrepJobs(
  database: PrismaClient,
  { branch, names, level }: GovernmentPrepTrack,
) {
  if (
    !branch ||
    !level ||
    !names ||
    typeof names !== 'object' ||
    Array.isArray(names)
  )
    return [];
  const name = names[branch];
  if (typeof name !== 'string' || !name.trim()) return [];
  const word = name.replace(/\s+engineering$/i, '').trim();
  // The word goes into a pattern, so accept plain words only.
  if (!/^[a-z ]+$/i.test(word)) return [];

  const candidates = await database.post.findMany({
    where: {
      ...activeApplicationWhere(),
      applicationLastDate: { not: null },
      minEducationLevel: level,
      educationRequired: { contains: word, mode: 'insensitive' },
    },
    select: publicFields,
    orderBy: [{ applicationLastDate: 'asc' }, { id: 'asc' }],
    take: 40,
  });

  return candidates
    .filter((job) => namesBranch(job.educationRequired ?? '', word))
    .slice(0, 6)
    .map((job) => ({
      ...publicJobPresentation(job),
      label: 'your degree qualifies',
    }));
}
