ALTER TABLE "ExamPaper" ADD COLUMN "jobId" TEXT;

CREATE INDEX "ExamPaper_jobId_idx" ON "ExamPaper"("jobId");

ALTER TABLE "ExamPaper"
    ADD CONSTRAINT "ExamPaper_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "Post"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
