import type { PrepSubject } from '@/lib/prep/types';
import { officialText } from '@/lib/prep/progress';

// The whole syllabus on one screen, so nobody has to open the PDF.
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
    <div className="corp-card gov-syllabus">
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
  );
}
