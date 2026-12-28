// What the preparation API returns, as far as the page uses it. Declared here
// because the web image is built without the backend's source.
export type PrepVideo = {
  id: string;
  youtubeId: string;
  title: string;
  language: string;
  minutes: number;
  kind: string;
};

type Material = {
  videos: PrepVideo[];
  reading: unknown;
  practiceSets: { setSlug: string; questionCount: number }[];
};

export type PrepSubject = Material & {
  id: string;
  title: string;
  marks: number | null;
  topics: (Material & {
    id: string;
    title: string;
    official: string | null;
    questionCount: number;
    notes: {
      why: string;
      master: string[];
      watch: { text: string; source: string; url: string } | null;
    } | null;
  })[];
};

export type GovernmentCourse = {
  id: string;
  names: unknown;
  family: string;
  exam: string | null;
  branch: string | null;
  published: boolean;
  orderNote: string;
  syllabusUrl: string;
  syllabusYear: number;
  practiceExamKey: string | null;
  subjects: PrepSubject[];
  papers: { id: string; examKey: string; slug: string; title: string }[];
  jobs: { id: string; slug: string | null; postName: string }[];
};

// The operator's course list and upload preview (/admin/courses).
export type CourseSummary = {
  id: string;
  name: string;
  published: boolean;
  topics: number;
  videos: number;
};
export type CourseChange = {
  id: string;
  name: string;
  status: 'new' | 'removed' | 'published' | 'unpublished' | 'kept';
  published: boolean;
  topicsAdded: number;
  topicsRemoved: number;
  videosAdded: number;
  videosRemoved: number;
};
export type CatalogueChanges = {
  courses: CourseChange[];
  removes: boolean;
  // The live courses this was compared with; publishing sends it back.
  version: string;
};
