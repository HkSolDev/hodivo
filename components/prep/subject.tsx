import Link from 'next/link';
import { StageDoneButton } from '@/components/corporate/prepare/role-progress';
import { StageVideo } from '@/components/corporate/prepare/stage-video';
import { stageDoneKey } from '@/lib/corporate/prepare';
import type { PrepSubject as Subject } from '@/lib/prep/types';

type Part = Pick<Subject, 'videos' | 'practiceSets' | 'reading'>;
type Reading = { title: string; source: string; url: string };

const LANGUAGES: Record<string, string> = {
  hi: 'Hindi',
  'hi-en': 'Hinglish',
  en: 'English',
};

// Videos, then reading, then practice. A part with nothing in it is not shown.
function Material({
  part,
  examKey,
  practiceLabel,
}: {
  part: Part;
  examKey: string | null;
  practiceLabel: string;
}) {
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
                  {link.title} · {link.source}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {examKey &&
        part.practiceSets.map((set) => (
          <p key={set.setSlug}>
            <Link
              className="corp-text-link"
              href={`/mock-tests/${examKey}/${set.setSlug}`}
            >
              {practiceLabel} ({set.questionCount} questions)
            </Link>
          </p>
        ))}
    </>
  );
}

// The official line often starts by repeating the topic's name.
const officialText = (title: string, official: string) =>
  official.toLowerCase().startsWith(`${title.toLowerCase()}:`)
    ? official.slice(title.length + 1).trim()
    : official;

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
      <Material
        part={subject}
        examKey={examKey}
        practiceLabel="Practise this subject"
      />
      {subject.topics.map((topic) => (
        <section key={topic.id} className="gov-prep-topic">
          <h3>{topic.title}</h3>
          {topic.official && (
            <p className="corp-muted">
              {officialText(topic.title, topic.official)}
            </p>
          )}
          <Material
            part={topic}
            examKey={examKey}
            practiceLabel="Practise this topic"
          />
          <StageDoneButton
            entryKey={stageDoneKey(courseId, topic.id)}
            stageTitle={topic.title}
          />
        </section>
      ))}
    </div>
  );
}
