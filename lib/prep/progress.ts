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
