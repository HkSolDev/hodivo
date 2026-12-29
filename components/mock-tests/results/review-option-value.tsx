import React from 'react';
import styles from '../mock-tests.module.css';
import type { ClientMockQuestion } from '../../../src/lib/mock-tests';
import { resolveDiagramImageSrc } from '../../../src/lib/mock-test-diagrams';
import { QuestionDiagram } from '../question-diagram';

function optionLabel(
  question: ClientMockQuestion,
  optionId: string | null,
): string {
  if (!optionId) return 'Skipped';
  const found = question.options.find((opt) => opt.id === optionId);
  if (!found) return optionId;
  if (!found.text.trim() && resolveDiagramImageSrc(found)) {
    const alt = found.diagramAlt?.trim();
    return `${found.id.toUpperCase()}. ${alt ? `[Diagram: ${alt}]` : '[Diagram option]'}`;
  }
  return `${found.id.toUpperCase()}. ${found.text}`;
}

export function ReviewOptionValue({
  question,
  optionId,
}: {
  question: ClientMockQuestion;
  optionId: string | null;
}) {
  const found = optionId
    ? question.options.find((opt) => opt.id === optionId)
    : undefined;
  const diagramSrc = found ? resolveDiagramImageSrc(found) : null;
  const label = optionLabel(question, optionId);
  if (!found || !diagramSrc) {
    return <span>{label}</span>;
  }
  return (
    <span className={styles.optionContent}>
      <span>{label}</span>
      <QuestionDiagram
        diagramUrl={found.diagramUrl}
        diagramSvg={found.diagramSvg}
        diagramAlt={found.diagramAlt}
        fallbackAlt={`Option ${found.id.toUpperCase()} diagram`}
        variant="review-option"
      />
    </span>
  );
}
