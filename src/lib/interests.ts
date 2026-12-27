import type { AccountTag, Prisma } from '../../generated/prisma/index.js';

export type InterestTag = 'GOVERNMENT' | 'CORPORATE';
export type InterestPrefs = { government: boolean; corporate: boolean };
export type InterestDb = Pick<
  Prisma.TransactionClient,
  '$executeRaw' | 'authUser'
>;

// Who gets the government email. An account no tag ever reached (made during a
// release, or tagging failed) still counts, so nobody silently drops off.
// governmentWhere is the same rule as a query.
export function receivesGovernmentEmail(tags: readonly AccountTag[]) {
  const has = (tag: AccountTag) => tags.includes(tag);
  return (
    (has('GOVERNMENT') || (!has('CORPORATE') && !has('EMAIL_CHOSEN'))) &&
    (has('STUDENT') || !has('ADVERTISER') || has('EMAIL_CHOSEN'))
  );
}

export const governmentWhere = {
  AND: [
    {
      OR: [
        { accountTags: { has: 'GOVERNMENT' } },
        {
          NOT: {
            accountTags: { hasSome: ['CORPORATE', 'EMAIL_CHOSEN'] },
          },
        },
      ],
    },
    {
      OR: [
        { accountTags: { hasSome: ['STUDENT', 'EMAIL_CHOSEN'] } },
        { NOT: { accountTags: { has: 'ADVERTISER' } } },
      ],
    },
  ],
} satisfies Prisma.AuthUserWhereInput;

export function readSectionTag(
  cookieHeader: string | null | undefined,
): InterestTag | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== 'hodivo_section') continue;
    const value = part.slice(eq + 1).trim();
    if (value === 'government') return 'GOVERNMENT';
    if (value === 'corporate') return 'CORPORATE';
    return null;
  }
  return null;
}

export async function addInterest(
  db: InterestDb,
  authUserId: string,
  tag: InterestTag,
  isNewAccount = false,
): Promise<void> {
  // An older account with no section tag gets government email. Adding
  // CORPORATE alone would end that, so it gets both.
  const keep = tag === 'CORPORATE' && !isNewAccount;
  // Single UPDATE avoids read-modify-write races dropping concurrent tags.
  await db.$executeRaw`
    UPDATE "AuthUser"
    SET "accountTags" = "accountTags"
      || CASE WHEN ${keep} AND NOT ("accountTags" && ARRAY['GOVERNMENT', 'CORPORATE']::"AccountTag"[])
         THEN ARRAY['GOVERNMENT'::"AccountTag"] ELSE ARRAY[]::"AccountTag"[] END
      || ${tag}::"AccountTag"
    WHERE "id" = ${authUserId}
      AND NOT (${tag}::"AccountTag" = ANY("accountTags"))
      AND NOT ('EMAIL_CHOSEN'::"AccountTag" = ANY("accountTags"))
  `;
}

export async function getInterests(
  db: Pick<InterestDb, 'authUser'>,
  authUserId: string,
): Promise<InterestPrefs> {
  const user = await db.authUser.findUniqueOrThrow({
    where: { id: authUserId },
    select: { accountTags: true },
  });
  return {
    government: receivesGovernmentEmail(user.accountTags),
    corporate: user.accountTags.includes('CORPORATE'),
  };
}

export async function setInterests(
  db: InterestDb,
  authUserId: string,
  prefs: InterestPrefs,
): Promise<InterestPrefs> {
  // Single UPDATE keeps unrelated tags such as ADVERTISER untouched.
  await db.$executeRaw`
    UPDATE "AuthUser"
    SET "accountTags" =
      array_remove(array_remove(array_remove("accountTags", 'GOVERNMENT'::"AccountTag"), 'CORPORATE'::"AccountTag"), 'EMAIL_CHOSEN'::"AccountTag")
      || ARRAY['EMAIL_CHOSEN'::"AccountTag"]
      || CASE WHEN ${prefs.government} THEN ARRAY['GOVERNMENT'::"AccountTag"] ELSE ARRAY[]::"AccountTag"[] END
      || CASE WHEN ${prefs.corporate} THEN ARRAY['CORPORATE'::"AccountTag"] ELSE ARRAY[]::"AccountTag"[] END
    WHERE "id" = ${authUserId}
  `;
  return { government: prefs.government, corporate: prefs.corporate };
}
