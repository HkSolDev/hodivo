// Where a slot sits, plus one shuffle number shared by every slot of a page view.
export type AdRotation = { seed: number; row: number; column: number };

export function parseAdRotation(value: unknown): AdRotation | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { seed, row, column } = value as Record<string, unknown>;
  const isCount = (n: unknown): n is number =>
    Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1_000_000_000;
  return isCount(seed) && isCount(row) && isCount(column)
    ? { seed, row, column }
    : undefined;
}

// Slots take ads in reading order across three columns, so neighbours differ.
// Exactly three ads would line up vertically, so each row then shifts by one.
export function adRotationIndex(
  { row, column }: AdRotation,
  adCount: number,
): number {
  return (row * (adCount === 3 ? 4 : 3) + column) % adCount;
}
