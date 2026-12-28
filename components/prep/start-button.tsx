'use client';

// Takes the student to the first topic they have not marked done.
import { useEffect, useRef } from 'react';
import { ActionButton } from '@/components/ui/action-button';
import { stageDoneKey } from '@/lib/corporate/prepare';
import { firstUnfinished } from '@/lib/prep/progress';
import { useProgress } from './use-progress';

export function StartButton({
  courseId,
  topics,
}: {
  courseId: string;
  topics: { id: string; title: string }[];
}) {
  const { items, ready } = useProgress();
  const keys = topics.map((topic) => stageDoneKey(courseId, topic.id));
  const next = firstUnfinished(keys, items);
  const topic = next ? topics[keys.indexOf(next)] : undefined;
  const opened = useRef(false);

  // Once, when the ticks are known, open the subject the student is on.
  useEffect(() => {
    if (!ready || !topic || opened.current) return;
    opened.current = true;
    const subject = document.getElementById(topic.id)?.closest('details');
    if (subject) subject.open = true;
  }, [ready, topic]);

  if (!ready || !topic) return null;

  const open = () => {
    const row = document.getElementById(topic.id);
    // A closed subject hides its topics, so open both before scrolling.
    const subject = row?.closest('details');
    if (subject) subject.open = true;
    const body = row?.querySelector('details');
    if (body) body.open = true;
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  };

  return (
    <ActionButton onClick={open}>
      {keys.some((key) => items.includes(key)) ? 'Continue' : 'Start'}:{' '}
      {topic.title}
    </ActionButton>
  );
}
