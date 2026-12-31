// Download file names: "HODIVO_" first, so people remember where the file came from.
export function downloadName(original: string, limitKB: number, type: string) {
  const base = original.replace(/\.[^/.]*$/, '') || 'file';
  return `HODIVO_${base}_${limitKB}kb.${type}`;
}

export function uniqueNames(names: string[]) {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : name.replace(/(\.[^.]*)$/, ` (${count})$1`);
  });
}
