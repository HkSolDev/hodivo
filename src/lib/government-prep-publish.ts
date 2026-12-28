// The one way a course file gets in, shared by the script and the admin page.
import type { PrismaClient } from '../../generated/prisma/index.js';
import { governmentPrepErrors } from '../../lib/prep/government.js';
import {
  importGovernmentPrep,
  type GovernmentPrepFile,
} from './government-prep.js';
import { loadCuratedPaperFixtures } from './mock-test-importer.js';
import { publishPendingOutbox } from './sync-outbox.js';

function practiceBank() {
  const bank = new Map<string, Set<string>>();
  for (const { exam, questions } of loadCuratedPaperFixtures()) {
    const ids = bank.get(exam.examKey) ?? new Set<string>();
    for (const { sectionId, topicId } of questions) {
      ids.add(sectionId);
      if (topicId) ids.add(`${sectionId}--${topicId}`);
    }
    bank.set(exam.examKey, ids);
  }
  return bank;
}

export function catalogueErrors(data: unknown) {
  const bank = practiceBank();
  return governmentPrepErrors(
    data,
    (exam) => bank.get(exam ?? '') ?? new Set<string>(),
  );
}

export async function publishCatalogue(
  database: PrismaClient,
  env: NodeJS.ProcessEnv,
  file: GovernmentPrepFile,
  check?: Parameters<typeof importGovernmentPrep>[2],
) {
  const counts = await importGovernmentPrep(database, file, check);
  // Failed publication leaves the committed outbox row pending for retry.
  await publishPendingOutbox({
    database,
    env,
    entityTypes: ['GOVERNMENT_PREP'],
  }).catch(() => undefined);
  return counts;
}
