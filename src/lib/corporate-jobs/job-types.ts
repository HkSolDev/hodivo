// Fixed words, because free text ("Full-time", "Permanent") cannot be filtered.
// Intake refuses anything else and the search filter offers the same four.
export const JOB_TYPES = [
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
] as const;
export type JobType = (typeof JOB_TYPES)[number];
