ALTER TABLE "MockTestAttempt"
  ADD COLUMN "practiceSlug" TEXT,
  ADD COLUMN "durationSeconds" INTEGER,
  ADD COLUMN "markedQuestionIds" JSONB;
