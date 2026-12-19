-- AlterTable
ALTER TABLE "AutomatedNoticeRecord" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "ExamRuleVersion" (
    "id" TEXT NOT NULL,
    "examKey" TEXT NOT NULL,
    "tierSlug" TEXT NOT NULL,
    "paperSlug" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "coveredCycles" JSONB NOT NULL,
    "verificationStatus" TEXT NOT NULL,
    "officialSources" JSONB NOT NULL,
    "config" JSONB NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamRuleVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockQuestion" (
    "id" TEXT NOT NULL,
    "sourcePaperId" TEXT NOT NULL,
    "examPaperId" TEXT,
    "sourceQuestionNumber" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "prompt" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "correctOptionId" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "answerSource" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockTestSet" (
    "id" TEXT NOT NULL,
    "examKey" TEXT NOT NULL,
    "setSlug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "questionIds" JSONB NOT NULL,
    "ruleVersionId" TEXT,
    "isCountOnly" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockTestSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockTestAttempt" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "ownerToken" TEXT NOT NULL,
    "questionIds" JSONB NOT NULL,
    "questionSnapshots" JSONB NOT NULL,
    "ruleVersionId" TEXT,
    "selections" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "result" JSONB,
    "priorAttemptId" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockTestAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExamRuleVersion_examKey_tierSlug_paperSlug_idx" ON "ExamRuleVersion"("examKey", "tierSlug", "paperSlug");

-- CreateIndex
CREATE UNIQUE INDEX "ExamRuleVersion_examKey_tierSlug_paperSlug_version_key" ON "ExamRuleVersion"("examKey", "tierSlug", "paperSlug", "version");

-- CreateIndex
CREATE INDEX "MockQuestion_sourcePaperId_idx" ON "MockQuestion"("sourcePaperId");

-- CreateIndex
CREATE INDEX "MockQuestion_section_topic_idx" ON "MockQuestion"("section", "topic");

-- CreateIndex
CREATE INDEX "MockQuestion_examPaperId_idx" ON "MockQuestion"("examPaperId");

-- CreateIndex
CREATE UNIQUE INDEX "MockQuestion_sourcePaperId_sourceQuestionNumber_language_key" ON "MockQuestion"("sourcePaperId", "sourceQuestionNumber", "language");

-- CreateIndex
CREATE INDEX "MockTestSet_examKey_idx" ON "MockTestSet"("examKey");

-- CreateIndex
CREATE UNIQUE INDEX "MockTestSet_examKey_setSlug_key" ON "MockTestSet"("examKey", "setSlug");

-- CreateIndex
CREATE INDEX "MockTestAttempt_setId_idx" ON "MockTestAttempt"("setId");

-- CreateIndex
CREATE INDEX "MockTestAttempt_ownerToken_idx" ON "MockTestAttempt"("ownerToken");

-- AddForeignKey
ALTER TABLE "MockQuestion" ADD CONSTRAINT "MockQuestion_examPaperId_fkey" FOREIGN KEY ("examPaperId") REFERENCES "ExamPaper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockTestSet" ADD CONSTRAINT "MockTestSet_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "ExamRuleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockTestAttempt" ADD CONSTRAINT "MockTestAttempt_setId_fkey" FOREIGN KEY ("setId") REFERENCES "MockTestSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MockTestAttempt" ADD CONSTRAINT "MockTestAttempt_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "ExamRuleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
