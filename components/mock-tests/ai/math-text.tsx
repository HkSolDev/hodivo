import React from 'react';
import katex from 'katex';
import styles from './ai.module.css';

/** Formulas sit between single dollar signs. */
function formulas(text: string) {
  // Every odd part was inside dollar signs. React escapes the other parts.
  return text.split(/\$\$?([^$]+)\$\$?/).map((part, index) =>
    index % 2 ? (
      <span
        key={index}
        className={styles.formula}
        dangerouslySetInnerHTML={{
          __html: katex.renderToString(part, {
            throwOnError: false,
            trust: false,
          }),
        }}
      />
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    ),
  );
}

/** Text from the AI. A ``` block is a drawing, shown with fixed-width letters. */
export const MathText = React.memo(function MathText({
  text,
}: {
  text: string;
}) {
  return text.split(/\n*```[^\n`]*\n([\s\S]*?)```\n*/).map((part, index) =>
    index % 2 ? (
      <pre key={index} className={styles.diagram}>
        {part.replace(/[\r\n]+$/, '')}
      </pre>
    ) : (
      <React.Fragment key={index}>{formulas(part)}</React.Fragment>
    ),
  );
});
