'use client';

// Takes the student to the first topic they have not marked done.
import { useStoredList } from '@/components/corporate/shared/use-stored-list';
import { ActionButton } from '@/components/ui/action-button';
import { DONE_KEY, stageDoneKey } from '@/lib/corporate/prepare';
import { firstUnfinished } from '@/lib/prep/progress';

export function StartButton({
  courseId,
  topicIds,
}: {
  courseId: string;
  topicIds: string[];
}) {
  const { items } = useStoredList(DONE_KEY);
  const keys = topicIds.map((id) => stageDoneKey(courseId, id));
  const next = firstUnfinished(keys, items);
  if (!next) return null;

  const open = () => {
    const topic = document.getElementById(topicIds[keys.indexOf(next)]!);
    const subject = topic?.closest('details');
    // A closed subject hides its topics, so open it before scrolling.
    if (subject) subject.open = true;
    topic?.scrollIntoView({ block: 'start' });
    topic?.focus({ preventScroll: true });
  };

  return (
    <ActionButton onClick={open}>
      {keys.some((key) => items.includes(key)) ? 'Continue' : 'Get started'}
    </ActionButton>
  );
}
