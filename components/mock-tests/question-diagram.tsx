import React from 'react';
import {
  resolveDiagramImageSrc,
  type MockDiagramFields,
} from '../../src/lib/mock-test-diagrams';
import styles from './mock-tests.module.css';

export type QuestionDiagramVariant = 'question' | 'option' | 'review-option';

const VARIANT_CLASS: Readonly<Record<QuestionDiagramVariant, string>> = {
  question: styles.diagramQuestion,
  option: styles.diagramOption,
  'review-option': styles.diagramReviewOption,
};

export function QuestionDiagram({
  diagramUrl,
  diagramSvg,
  diagramAlt,
  fallbackAlt = 'Question diagram',
  variant = 'question',
}: MockDiagramFields & {
  fallbackAlt?: string;
  variant?: QuestionDiagramVariant;
}) {
  const src = resolveDiagramImageSrc({ diagramUrl, diagramSvg, diagramAlt });
  if (!src) return null;
  const alt = diagramAlt?.trim() || fallbackAlt;
  return (
    // Use phrasing content so diagrams stay valid inside <button> and <span> wrappers without hydration mismatches.
    <span className={`${styles.diagramFrame} ${VARIANT_CLASS[variant]}`}>
      <img src={src} alt={alt} loading="lazy" />
    </span>
  );
}
