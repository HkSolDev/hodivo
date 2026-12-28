// Server-side reads of the government preparation API.
import type { GovernmentCourse } from './types';

// Draft courses are for local preview: a production build never sends the token.
// Anyone who can open the preview server sees drafts, so keep it on your machine
// or your own network.
const preview = () =>
  process.env.NODE_ENV !== 'production' && process.env.GOV_PREP_PREVIEW_TOKEN;

async function read<T>(path: string): Promise<T | null> {
  const token = preview();
  const response = await fetch(
    `${process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081'}/api/prep/government${path}`,
    {
      cache: 'no-store',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Preparation API ${response.status}`);
  return (await response.json()) as T;
}

export async function readCourses() {
  const list = await read<{
    courses: {
      id: string;
      names: Record<string, string>;
      family: string;
      exam: string | null;
      branch: string | null;
    }[];
  }>('');
  return list?.courses ?? [];
}

// The address is family/exam/branch, leaving out the parts a course lacks.
export async function readCourseAt(path: string[]) {
  const course = (await readCourses()).find(
    ({ family, exam, branch }) =>
      [family, exam, branch].filter(Boolean).join('/') === path.join('/'),
  );
  return course ? read<GovernmentCourse>(`/${course.id}`) : null;
}
