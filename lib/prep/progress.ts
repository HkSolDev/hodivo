// Students may finish topics in any order, so this looks for the first gap.
export const firstUnfinished = (
  ids: readonly string[],
  done: readonly string[],
) => ids.find((id) => !done.includes(id)) ?? null;

// The official line often starts by repeating the topic's name.
export const officialText = (title: string, official: string) =>
  official.toLowerCase().startsWith(`${title.toLowerCase()}:`)
    ? official.slice(title.length + 1).trim()
    : official;

// A tick is stored everywhere as "courseId:itemId".
export const progressItem = (key: string) => {
  const split = key.indexOf(':');
  return split > 0
    ? { courseId: key.slice(0, split), itemId: key.slice(split + 1) }
    : null;
};

// What the student last tapped shows even before the server has confirmed it.
export const withUnsaved = (
  saved: readonly string[],
  unsaved: ReadonlyMap<string, boolean>,
) => [
  ...saved.filter((key) => !unsaved.has(key)),
  ...[...unsaved].filter(([, done]) => done).map(([key]) => key),
];

export const importBatches = (keys: readonly string[]) => {
  const items = keys.map(progressItem).filter((item) => item !== null);
  return Array.from({ length: Math.ceil(items.length / 500) }, (_, i) =>
    items.slice(i * 500, i * 500 + 500),
  );
};

// A course's address is family/exam/branch, leaving out the parts it lacks.
export const coursePath = (course: {
  family: string;
  exam: string | null;
  branch: string | null;
}) => [course.family, course.exam, course.branch].filter(Boolean).join('/');
