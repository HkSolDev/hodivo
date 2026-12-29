import React from 'react';
import type { SectionChoice } from './setup-choices';
import styles from './setup.module.css';

export function SectionPicker({
  sections,
  ticked,
  onChange,
}: {
  sections: readonly SectionChoice[];
  ticked: readonly string[];
  onChange: (ticked: string[]) => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend>Sections</legend>
      {sections.map(({ sectionId, label, questionCount }) => (
        <label key={sectionId} className={styles.check}>
          <input
            type="checkbox"
            checked={ticked.includes(sectionId)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...ticked, sectionId]
                  : ticked.filter((id) => id !== sectionId),
              )
            }
          />
          {label} ({questionCount})
        </label>
      ))}
    </fieldset>
  );
}
