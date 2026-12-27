// A role's whole learning path, checked as one: it is saved all or nothing.
import { FIELDS } from './fields.js';
import { readStage } from './parse-stage.js';
import type { ParsedStage } from './parse-stage.js';
import { readObject } from './read-object.js';
import { roleKey } from './role-key.js';

const MAX_STAGES = 20;
const ACCEPTED = new Set(['field', 'role', 'stages']);

export type ParsedRoadmap = {
  field: (typeof FIELDS)[number];
  role: string;
  stages: ParsedStage[];
};

export function parseRoadmap(
  input: unknown,
): { ok: true; value: ParsedRoadmap } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const object = readObject(input, ACCEPTED, '', errors);
  const { read, value } = object;
  const role = read.text('role');
  const head = object.finish({ field: read.oneOf('field', FIELDS), role });
  if (role && !roleKey(role)) errors.push('role');

  const list = Array.isArray(value.stages) ? value.stages : [];
  if (!list.length || list.length > MAX_STAGES) errors.push('stages');
  const stages = list
    .slice(0, MAX_STAGES)
    .map((item, index) => readStage(item, `stages.${index}.`, errors));
  const keys = new Set<string | null>();
  stages.forEach((stage, index) => {
    if (keys.has(stage.key)) errors.push(`stages.${index}.key`);
    keys.add(stage.key);
  });

  return errors.length
    ? { ok: false, errors: [...new Set(errors)] }
    : { ok: true, value: { ...head, stages } as ParsedRoadmap };
}
