import { StageDoneButton } from '@/components/corporate/prepare/role-progress';
import { StageVideo } from '@/components/corporate/prepare/stage-video';
import { TopicNotes } from '@/components/prep/topic-notes';
import { ActionButton } from '@/components/ui/action-button';
import { plural, stageDoneKey } from '@/lib/corporate/prepare';
import { officialText } from '@/lib/prep/progress';
import type { PrepSubject as Subject } from '@/lib/prep/types';

type Part = Pick<Subject, 'videos' | 'reading'>;
type Reading = { title: string; source: string; url: string };

const LANGUAGES: Record<string, string> = {
  hi: 'Hindi',
  'hi-en': 'Hinglish',
  en: 'English',
};

// Videos then reading. A part with nothing in it is not shown.
function Material({ part }: { part: Part }) {
  const reading = part.reading as Reading[];
  return (
    <>
      {part.videos.length > 0 && (
        <div className="corp-prep-videos">
          {part.videos.map((video) => (
            <StageVideo
              key={video.id}
              video={{
                youtubeId: video.youtubeId,
                title: video.title,
                durationSeconds: video.minutes * 60,
                thumbnailUrl: `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`,
                tier: video.kind === 'MAIN' ? 'CORE' : 'DEEP',
                note: LANGUAGES[video.language] ?? video.language,
              }}
            />
          ))}
        </div>
      )}
      {reading.length > 0 && (
        <div className="corp-prep-section">
          <h4 className="corp-prep-eyebrow">Good to read</h4>
          <ul className="corp-prep-links">
            {reading.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noopener noreferrer">
                  <span className="corp-prep-link-title">{link.title}</span>
                  <span className="corp-prep-link-source">{link.source} ↗</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// Practice comes after the learning, as a button.
function Practice({
  sets,
  examKey,
  label,
}: {
  sets: Subject['practiceSets'];
  examKey: string | null;
  label: string;
}) {
  if (!examKey) return null;
  return sets.map((set) => (
    <ActionButton
      key={set.setSlug}
      href={`/mock-tests/${examKey}/${set.setSlug}`}
    >
      {label} {plural(set.questionCount, 'question')}
    </ActionButton>
  ));
}

export function PrepSubject({
  courseId,
  examKey,
  subject,
}: {
  courseId: string;
  examKey: string | null;
  subject: Subject;
}) {
  return (
    <div className="corp-prep-body">
      {subject.marks && (
        <p className="corp-muted">About {subject.marks} marks</p>
      )}
      <Material part={subject} />
      {subject.topics.map((topic) => (
        // The id and tabIndex let "Get started" move here.
        <section
          key={topic.id}
          id={topic.id}
          tabIndex={-1}
          className="gov-prep-topic"
        >
          <h3>{topic.title}</h3>
          {!topic.notes && topic.official && (
            <p className="corp-muted">
              {officialText(topic.title, topic.official)}
            </p>
          )}
          {topic.notes && (
            <TopicNotes notes={topic.notes} asked={topic.questionCount} />
          )}
          <Material part={topic} />
          <div className="gov-prep-actions">
            <Practice
              sets={topic.practiceSets}
              examKey={examKey}
              label="Practise"
            />
            <StageDoneButton
              entryKey={stageDoneKey(courseId, topic.id)}
              stageTitle={topic.title}
              className="button button-secondary button-auto"
            />
          </div>
        </section>
      ))}
      {examKey && subject.practiceSets.length > 0 && (
        <section className="gov-prep-topic">
          <h3>Practise the whole subject</h3>
          <div className="gov-prep-actions">
            <Practice
              sets={subject.practiceSets}
              examKey={examKey}
              label="Practise"
            />
          </div>
        </section>
      )}
    </div>
  );
}
