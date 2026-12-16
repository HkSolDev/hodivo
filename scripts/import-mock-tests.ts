import { prisma } from '../src/db.js';
import { importMockTestsV0 } from '../src/lib/mock-test-importer.js';

async function main() {
  const summary = await importMockTestsV0(prisma);
  console.log(
    JSON.stringify({
      status: 'ok',
      ruleId: summary.ruleId,
      setId: summary.setId,
      questionCount: summary.questionIds.length,
    }),
  );
}

main()
  .catch((error) => {
    console.error('Mock tests import failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
