/**
 * Writes one paper's questions as en.json, the translator's input.
 * Usage: DATABASE_URL=… node --import tsx scripts/export-mock-questions.ts <sourcePaperId> <folder>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../src/db.js';
import { cleanMockQuestionText } from '../src/lib/mock-question-text.js';
import { optionTexts } from '../src/lib/mock-translations.js';

const [sourcePaperId, folder] = process.argv.slice(2);
if (!sourcePaperId || !folder) {
  throw new Error('Give the source paper id and the output folder.');
}
const rows = await prisma.mockQuestion.findMany({
  where: { sourcePaperId },
  orderBy: { sourceQuestionNumber: 'asc' },
});
if (!rows.length) throw new Error(`No questions for ${sourcePaperId}.`);
const questions = rows.map((row) => ({
  id: row.id,
  section: row.section,
  prompt: cleanMockQuestionText(row.prompt),
  options: Object.fromEntries(
    Object.entries(optionTexts(row.options)).map(([id, text]) => [
      id,
      cleanMockQuestionText(text),
    ]),
  ),
  explanation: '',
  // The student sees the figure beside the translated text.
  ...(row.diagramUrl || row.diagramSvg ? { hasFigure: true } : {}),
}));
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'en.json'), JSON.stringify(questions, null, 1));
console.log(`${questions.length} questions`);
await prisma.$disconnect();
