ALTER TABLE "MockQuestion" ADD COLUMN "answerMatchMode" TEXT NOT NULL DEFAULT 'exact';
ALTER TABLE "MockQuestion" ADD CONSTRAINT "MockQuestion_answerMatchMode_check" CHECK ("answerMatchMode" IN ('exact', 'any'));
