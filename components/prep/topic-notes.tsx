import { plural } from '@/lib/corporate/prepare';
import type { PrepSubject } from '@/lib/prep/types';

// What a student wants to know before starting a topic, at a glance.
export function TopicNotes({
  notes,
  asked,
}: {
  notes: NonNullable<PrepSubject['topics'][number]['notes']>;
  asked: number;
}) {
  return (
    <div className="corp-prep-two-col gov-notes">
      <div>
        <h4 className="corp-prep-eyebrow">Why it matters</h4>
        <p>{notes.why}</p>
        {asked > 0 && (
          <p className="corp-muted">
            {plural(asked, 'question')} in our past papers
          </p>
        )}
        {notes.watch && (
          <>
            <h4 className="corp-prep-eyebrow">Watch out</h4>
            <p>{notes.watch.text}</p>
            <a
              className="corp-prep-link-source"
              href={notes.watch.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {notes.watch.source} ↗
            </a>
          </>
        )}
      </div>
      <div>
        <h4 className="corp-prep-eyebrow">What to master</h4>
        <ul className="corp-prep-skills">
          {notes.master.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
