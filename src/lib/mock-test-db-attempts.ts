import crypto from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { catalogueQueries } from './mock-test-store/catalogue.js';
import { attemptQueries } from './mock-test-store/attempts.js';
import { attemptStarts } from './mock-test-store/start.js';
import { attemptGrading } from './mock-test-store/grading.js';
import { findMistakes } from './mock-test-store/mistakes.js';

export {
  toStoredQuestion,
  toSanitizedQuestion,
  type SanitizedMockQuestion,
} from './mock-test-store/snapshots.js';
export { resolveDbSetQuestions } from './mock-test-store/questions.js';
export {
  formatRuleMarkingLabel,
  formatRulePreviewNote,
} from './mock-test-store/rules.js';

export const MOCK_TEST_OWNER_COOKIE = 'hodivo_mock_owner';

export function readMockTestOwnerToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === MOCK_TEST_OWNER_COOKIE) {
      const value = rest.join('=').trim();
      return value.length > 0 ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function createMockTestOwnerToken(): string {
  return crypto.randomUUID();
}

export function createMockTestDbAttemptStore(
  database: PrismaClient = prisma,
  options?: { now?: () => number; readDatabase?: PrismaClient },
) {
  const now = options?.now ?? (() => Date.now());

  return {
    ...attemptQueries(database, now),
    ...attemptStarts(database, now, options?.readDatabase ?? database),
    ...attemptGrading(database, now),
    ...catalogueQueries(database),
    async countMistakes(examKey: string, ownerToken: string) {
      const found = await findMistakes(database, examKey, ownerToken);
      return found && found.ids.length;
    },
  };
}

export const mockTestDbAttemptStore = createMockTestDbAttemptStore();
