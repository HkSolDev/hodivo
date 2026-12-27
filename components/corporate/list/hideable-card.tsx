'use client';

// "Hide" is the person's own choice, kept only in this browser. The card itself
// is rendered on the server and passed in, so search engines still read it.
import { Icon } from '../shared/icons';
import { useStoredList } from '../shared/use-stored-list';

const KEY = 'hodivo_corp_hidden';

export function HideableCard({
  cardKey,
  title,
  save,
  children,
}: {
  cardKey: string;
  title: string;
  save: React.ReactNode;
  children: React.ReactNode;
}) {
  const { items: hidden, toggle } = useStoredList(KEY);
  const isHidden = hidden.includes(cardKey);

  if (isHidden) {
    return (
      <div className="corp-card corp-card-hidden">
        <span className="corp-muted">Hidden: {title}</span>
        <button
          type="button"
          className="corp-hide corp-undo"
          onClick={() => toggle(cardKey)}
        >
          Undo
        </button>
      </div>
    );
  }
  return (
    <article className="corp-card corp-job-card">
      <div className="corp-card-body">{children}</div>
      <div className="corp-card-actions">
        {save}
        <button
          type="button"
          className="corp-hide"
          aria-label={`Hide ${title}`}
          title="Hide job"
          onClick={() => toggle(cardKey)}
        >
          <Icon name="eyeOff" />
        </button>
      </div>
    </article>
  );
}
