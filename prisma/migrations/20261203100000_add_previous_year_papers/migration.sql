-- CreateEnum
CREATE TYPE "AnswerKeyStatus" AS ENUM ('NONE', 'PROVISIONAL', 'FINAL');

-- AlterTable
ALTER TABLE "Post" ADD COLUMN "examKey" TEXT;

-- CreateTable
CREATE TABLE "ExamPaper" (
    "id" TEXT NOT NULL,
    "examKey" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "examName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "stageOrPaper" TEXT,
    "language" TEXT,
    "questionCount" INTEGER,
    "durationMinutes" INTEGER,
    "maxMarks" INTEGER,
    "questionPaperR2Url" TEXT,
    "questionPaperOfficialUrl" TEXT,
    "questionPaperHash" TEXT,
    "questionPaperSizeBytes" INTEGER,
    "answerKeyR2Url" TEXT,
    "answerKeyOfficialUrl" TEXT,
    "answerKeyHash" TEXT,
    "answerKeySizeBytes" INTEGER,
    "answerKeyStatus" "AnswerKeyStatus" NOT NULL DEFAULT 'NONE',
    "previewQuestions" JSONB,
    "autoCheckEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamPaper_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamPaperCacheRevision" (
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "revision" UUID NOT NULL DEFAULT gen_random_uuid(),

    CONSTRAINT "ExamPaperCacheRevision_pkey" PRIMARY KEY ("singleton"),
    CONSTRAINT "ExamPaperCacheRevision_singleton_check" CHECK ("singleton")
);

-- CreateIndex
CREATE INDEX "Post_examKey_idx" ON "Post"("examKey");

-- CreateIndex
CREATE INDEX "ExamPaper_examKey_idx" ON "ExamPaper"("examKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExamPaper_examKey_slug_key" ON "ExamPaper"("examKey", "slug");

-- Seed singleton revision row idempotently
INSERT INTO "ExamPaperCacheRevision" ("singleton") VALUES (true) ON CONFLICT ("singleton") DO NOTHING;

-- Advance revision atomically inside the mutating transaction (isolated-schema safe).
CREATE FUNCTION advance_exam_paper_cache_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    UPDATE "ExamPaperCacheRevision" SET "revision" = gen_random_uuid() WHERE "singleton";
    RETURN NULL;
END;
$$;

CREATE TRIGGER exam_paper_cache_revision_paper
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "ExamPaper"
FOR EACH STATEMENT EXECUTE FUNCTION advance_exam_paper_cache_revision();

CREATE TRIGGER exam_paper_cache_revision_post_insert
AFTER INSERT ON "Post"
FOR EACH ROW WHEN (NEW."examKey" IS NOT NULL)
EXECUTE FUNCTION advance_exam_paper_cache_revision();

CREATE TRIGGER exam_paper_cache_revision_post_delete
AFTER DELETE ON "Post"
FOR EACH ROW WHEN (OLD."examKey" IS NOT NULL)
EXECUTE FUNCTION advance_exam_paper_cache_revision();

CREATE TRIGGER exam_paper_cache_revision_post_update
AFTER UPDATE ON "Post"
FOR EACH ROW WHEN (
    OLD."examKey" IS DISTINCT FROM NEW."examKey"
    OR (
        (OLD."examKey" IS NOT NULL OR NEW."examKey" IS NOT NULL)
        AND ROW(
            OLD.id, OLD.slug, OLD."postName", OLD.organization,
            OLD."applicationLastDate", OLD."officialPostedDate", OLD."publishedAt"
        ) IS DISTINCT FROM ROW(
            NEW.id, NEW.slug, NEW."postName", NEW.organization,
            NEW."applicationLastDate", NEW."officialPostedDate", NEW."publishedAt"
        )
    )
) EXECUTE FUNCTION advance_exam_paper_cache_revision();
