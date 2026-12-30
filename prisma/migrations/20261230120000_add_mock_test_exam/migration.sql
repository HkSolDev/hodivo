-- Additive only: older code ignores the new table and column.
ALTER TABLE "MockTestSet" ADD COLUMN "paper" JSONB;

CREATE TABLE "MockTestExam" (
    "examKey" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "groupLabel" TEXT NOT NULL,
    "examName" TEXT NOT NULL,
    "examFullName" TEXT NOT NULL,
    "stageLabel" TEXT NOT NULL,
    "paperTypeLabel" TEXT NOT NULL,
    "verificationStatus" TEXT NOT NULL,
    "blockSubjects" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockTestExam_pkey" PRIMARY KEY ("examKey")
);
