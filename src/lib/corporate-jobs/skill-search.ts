// Skills are stored as lists, and Prisma can only match a whole list item with
// the same capitals. People type "excel" or "react", so this one search is SQL.
import type { PrismaClient } from '../../../generated/prisma/index.js';

// ponytail: reads every live job's skill lists. Add a lowercased search column
// with a trigram index when this shows up in timings.
export async function jobIdsWithSkill(db: PrismaClient, text: string) {
  // Whole words only, so "java" does not find JavaScript and "c" not C++.
  const escaped = text.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wholeWord = `(^|[^[:alnum:]])${escaped}($|[^[:alnum:]+#])`;
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "CorporateJob"
    WHERE "status" = 'LIVE' AND EXISTS (
      SELECT 1 FROM unnest("mustHaveSkills" || "goodToHaveSkills") AS skill
      WHERE lower(skill) ~ ${wholeWord}
    )`;
  return rows.map((row) => row.id);
}
