import type { PrepSubject } from '@/lib/prep/types';
import { officialText } from '@/lib/prep/progress';

// The whole syllabus on one screen, for reading it through before starting.
// A native popover: no script, and Escape or a tap outside closes it.
export function Syllabus({
  subjects,
  sourceUrl,
  year,
}: {
  subjects: PrepSubject[];
  sourceUrl: string;
  year: number;
}) {
  return (
    <>
      <button
        type="button"
        className="button button-secondary button-auto"
        popoverTarget="full-syllabus"
      >
        Full syllabus
      </button>
      <div id="full-syllabus" popover="auto" className="gov-syllabus">
        <button
          type="button"
          className="button button-secondary button-auto gov-syllabus-close"
          popoverTarget="full-syllabus"
          popoverTargetAction="hide"
        >
          Close
        </button>
        {subjects.map((subject, index) => (
          <section key={subject.id}>
            <h2>
              {index + 1}. {subject.title}
            </h2>
            {subject.marks && (
              <p className="corp-muted">About {subject.marks} marks</p>
            )}
            <dl>
              {subject.topics.map((topic) => (
                <div key={topic.id}>
                  <dt>{topic.title}</dt>
                  {topic.official && (
                    <dd>{officialText(topic.title, topic.official)}</dd>
                  )}
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="corp-muted">
          Source:{' '}
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
            official {year} syllabus
          </a>
        </p>
      </div>
    </>
  );
}
