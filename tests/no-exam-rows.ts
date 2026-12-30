// For fake databases: no MockTestExam row, so reads use the code fallback.
export const noExamRows = {
  findUnique: async () => null,
  findMany: async () => [],
  createMany: async () => ({ count: 1 }),
};
