// A stable ID for each chosen file, used as its key in the grid.
const ids = new WeakMap<File, string>();

// Two picks of the same photo share name, size and date, so identify by object.
export function idFor(file: File) {
  const id = ids.get(file) ?? crypto.randomUUID();
  ids.set(file, id);
  return id;
}
