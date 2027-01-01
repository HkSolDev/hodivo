import { pickSafeOptionalDiagramFields } from '../mock-test-diagrams.js';
import {
  freshTranslations,
  type QuestionTranslations,
} from '../mock-translations.js';
import { stripTexEscapes } from '../mock-question-text.js';
import {
  formatMockTestLabel,
  isMultiSelectQuestion,
  isNatQuestion,
  resolveQuestionType,
  type AnswerMatchMode,
  type MockQuestionType,
} from '../mock-tests.js';

interface DbMockTestOption {
  id: string;
  text: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
}

export interface DbMockTestStoredQuestion {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  officialQuestionId: string | null;
  questionType: MockQuestionType;
  sectionId: string;
  topicId: string;
  language: string;
  prompt: string;
  translations?: QuestionTranslations;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: DbMockTestOption[];
  correctOptionId: string;
  correctOptionIds?: string[];
  answerMatchMode?: AnswerMatchMode;
  natMin?: number | null;
  natMax?: number | null;
  explanation: string;
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

function sanitizeOption(opt: DbMockTestOption): DbMockTestOption {
  return {
    id: opt.id,
    // Papers imported before the importer did this still hold the escapes.
    text: stripTexEscapes(opt.text),
    ...pickSafeOptionalDiagramFields(opt),
  };
}

export function toStoredQuestion(row: {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  section: string;
  topic: string;
  language: string;
  questionType?: string | null;
  prompt: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: unknown;
  correctOptionId: string;
  correctOptionIds?: string[];
  answerMatchMode?: string;
  natMin?: number | null;
  natMax?: number | null;
  explanation: string;
  answerSource: string;
  translations?: unknown;
}): DbMockTestStoredQuestion {
  const questionType = resolveQuestionType(row);
  if (questionType === 'nat') {
    return {
      id: row.id,
      sourcePaperId: row.sourcePaperId,
      sourceQuestionNumber: row.sourceQuestionNumber,
      officialQuestionId: null,
      questionType: 'nat',
      sectionId: row.section,
      topicId: row.topic,
      language: row.language,
      prompt: stripTexEscapes(row.prompt),
      ...pickSafeOptionalDiagramFields(row),
      options: [],
      translations: freshTranslations(row),
      correctOptionId: '',
      ...(typeof row.natMin === 'number' && Number.isFinite(row.natMin)
        ? { natMin: row.natMin }
        : {}),
      ...(typeof row.natMax === 'number' && Number.isFinite(row.natMax)
        ? { natMax: row.natMax }
        : {}),
      explanation: row.explanation,
      answerSource:
        row.answerSource as DbMockTestStoredQuestion['answerSource'],
    };
  }
  return {
    id: row.id,
    sourcePaperId: row.sourcePaperId,
    sourceQuestionNumber: row.sourceQuestionNumber,
    officialQuestionId: null,
    questionType,
    sectionId: row.section,
    topicId: row.topic,
    language: row.language,
    prompt: stripTexEscapes(row.prompt),
    ...pickSafeOptionalDiagramFields(row),
    options: (row.options as DbMockTestOption[]).map(sanitizeOption),
    translations: freshTranslations(row),
    correctOptionId: row.correctOptionId,
    correctOptionIds: row.correctOptionIds,
    ...(row.answerMatchMode === 'any' || row.answerMatchMode === 'exact'
      ? { answerMatchMode: row.answerMatchMode }
      : {}),
    explanation: row.explanation,
    answerSource: row.answerSource as DbMockTestStoredQuestion['answerSource'],
  };
}

export interface SanitizedMockQuestion {
  allowsMultiple?: boolean;
  questionType?: MockQuestionType;
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  sectionId: string;
  sectionLabel: string;
  topicId: string;
  topicLabel: string;
  language: string;
  prompt: string;
  translations?: QuestionTranslations;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: DbMockTestOption[];
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

export function toSanitizedQuestion(
  q: DbMockTestStoredQuestion,
): SanitizedMockQuestion {
  if (isNatQuestion(q)) {
    return {
      questionType: 'nat',
      id: q.id,
      sourcePaperId: q.sourcePaperId,
      sourceQuestionNumber: q.sourceQuestionNumber,
      sectionId: q.sectionId,
      sectionLabel: formatMockTestLabel(q.sectionId),
      topicId: q.topicId,
      topicLabel: formatMockTestLabel(q.topicId),
      language: q.language,
      prompt: q.prompt,
      ...pickSafeOptionalDiagramFields(q),
      options: [],
      ...(q.translations ? { translations: q.translations } : {}),
      answerSource: q.answerSource,
    };
  }
  return {
    id: q.id,
    sourcePaperId: q.sourcePaperId,
    sourceQuestionNumber: q.sourceQuestionNumber,
    sectionId: q.sectionId,
    sectionLabel: formatMockTestLabel(q.sectionId),
    topicId: q.topicId,
    topicLabel: formatMockTestLabel(q.topicId),
    language: q.language,
    prompt: q.prompt,
    ...pickSafeOptionalDiagramFields(q),
    options: q.options.map(sanitizeOption),
    ...(q.translations ? { translations: q.translations } : {}),
    ...(isMultiSelectQuestion(q) ? { allowsMultiple: true } : {}),
    answerSource: q.answerSource,
  };
}
