// Fill the catalogues a sitemap test does not exercise.
export const emptyCatalogues = new Map<string, unknown>([
  ['/api/mock-tests', { exams: [] }],
  ['/api/prep/government', { courses: [] }],
  ['/api/papers', { hubs: [] }],
  ['/api/exam-updates', { items: [], nextCursor: null }],
  ['/api/corporate/jobs', { data: [], pagination: { totalPages: 0 } }],
  ['/api/corporate/roles', { roles: [] }],
]);
