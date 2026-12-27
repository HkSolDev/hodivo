// Readers for one untrusted value each. Missing means null; a wrong value is
// recorded as an error, never silently dropped or guessed.
export function fieldReader(input: Record<string, unknown>, errors: string[]) {
  const fail = (key: string) => {
    errors.push(key);
    return null;
  };
  const missing = (key: string) =>
    input[key] === undefined || input[key] === null;
  const isText = (value: unknown, max: number): value is string =>
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= max &&
    // PostgreSQL cannot store a null character.
    !value.includes('\u0000');

  return {
    text(key: string, max = 300): string | null {
      const value = input[key];
      if (missing(key)) return null;
      return isText(value, max) ? value.trim() : fail(key);
    },
    list(key: string): string[] {
      const value = input[key];
      if (missing(key)) return [];
      if (
        Array.isArray(value) &&
        value.length <= 50 &&
        value.every((item) => isText(item, 200))
      ) {
        return value.map((item: string) => item.trim());
      }
      fail(key);
      return [];
    },
    oneOf<T extends string>(key: string, allowed: readonly T[]): T | null {
      if (missing(key)) return null;
      return allowed.find((item) => item === input[key]) ?? fail(key);
    },
    amount(key: string): number | null {
      const value = input[key];
      if (missing(key)) return null;
      return typeof value === 'number' && value >= 0 && value < 1e12
        ? value
        : fail(key);
    },
    flag(key: string): boolean | null {
      const value = input[key];
      if (missing(key)) return null;
      return typeof value === 'boolean' ? value : fail(key);
    },
    date(key: string): Date | null {
      const value = input[key];
      if (missing(key)) return null;
      if (typeof value !== 'string') return fail(key);
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
        ? date
        : fail(key);
    },
  };
}
