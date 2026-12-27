// Shared by the roadmap checks: an untrusted object with a fixed set of names.
import { fieldReader } from './read-fields.js';

// Returns a reader and a function that records which values were wrong, each
// prefixed with where it sits, such as "stages.0.videos.1.".
export function readObject(
  input: unknown,
  accepted: ReadonlySet<string>,
  at: string,
  errors: string[],
) {
  const isObject =
    typeof input === 'object' && input !== null && !Array.isArray(input);
  const value = (isObject ? input : {}) as Record<string, unknown>;
  const wrong: string[] = Object.keys(value).filter(
    (key) => !accepted.has(key),
  );
  if (!isObject) errors.push(at.slice(0, -1) || 'body');
  return {
    value,
    read: fieldReader(value, wrong),
    finish<T extends object>(result: T, optional: string[] = []): T {
      for (const [key, item] of Object.entries(result)) {
        if (item === null && !optional.includes(key)) wrong.push(key);
      }
      errors.push(...new Set(wrong.map((key) => at + key)));
      return result;
    },
  };
}
