-- CreateEnum
CREATE TYPE "RecruitmentUpdateKind" AS ENUM ('RESULT', 'ADMIT_CARD', 'CITY_DETAILS');

-- CreateEnum
CREATE TYPE "RecruitmentUpdateScope" AS ENUM ('RECRUITMENT_WIDE', 'POST_SCOPED', 'LIMITED_OR_UNRESOLVED');

-- CreateEnum
CREATE TYPE "RecruitmentUpdateStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PUBLISHED');

-- CreateTable
CREATE TABLE "Recruitment" (
    "id" TEXT NOT NULL,
    "identityKey" TEXT NOT NULL,
    "issuerKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "cycleLabel" TEXT NOT NULL,
    "advertisementNumber" TEXT,
    "officialNotificationUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recruitment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Recruitment_identityKey_key" ON "Recruitment"("identityKey");

-- CreateIndex
CREATE INDEX "Recruitment_issuerKey_idx" ON "Recruitment"("issuerKey");

-- CreateIndex
CREATE INDEX "Recruitment_title_idx" ON "Recruitment"("title");

-- AlterTable
ALTER TABLE "Post" ADD COLUMN "recruitmentId" TEXT;

-- CreateIndex
CREATE INDEX "Post_recruitmentId_idx" ON "Post"("recruitmentId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_recruitmentId_fkey" FOREIGN KEY ("recruitmentId") REFERENCES "Recruitment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "RecruitmentUpdate" (
    "id" TEXT NOT NULL,
    "recruitmentId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sourceItemKey" TEXT NOT NULL,
    "kind" "RecruitmentUpdateKind" NOT NULL,
    "scope" "RecruitmentUpdateScope" NOT NULL,
    "stage" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "officialNoticeUrl" TEXT NOT NULL,
    "officialPublishedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "status" "RecruitmentUpdateStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "supersedesUpdateId" TEXT,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecruitmentUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecruitmentUpdate_slug_key" ON "RecruitmentUpdate"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "RecruitmentUpdate_recruitmentId_sourceItemKey_key" ON "RecruitmentUpdate"("recruitmentId", "sourceItemKey");

-- CreateIndex
CREATE INDEX "RecruitmentUpdate_status_publishedAt_idx" ON "RecruitmentUpdate"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "RecruitmentUpdate_recruitmentId_status_idx" ON "RecruitmentUpdate"("recruitmentId", "status");

-- CreateIndex
CREATE INDEX "RecruitmentUpdate_kind_status_idx" ON "RecruitmentUpdate"("kind", "status");

-- AddForeignKey
ALTER TABLE "RecruitmentUpdate" ADD CONSTRAINT "RecruitmentUpdate_recruitmentId_fkey" FOREIGN KEY ("recruitmentId") REFERENCES "Recruitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecruitmentUpdate" ADD CONSTRAINT "RecruitmentUpdate_supersedesUpdateId_fkey" FOREIGN KEY ("supersedesUpdateId") REFERENCES "RecruitmentUpdate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "RecruitmentUpdatePost" (
    "updateId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,

    CONSTRAINT "RecruitmentUpdatePost_pkey" PRIMARY KEY ("updateId", "postId")
);

-- CreateIndex
CREATE INDEX "RecruitmentUpdatePost_postId_idx" ON "RecruitmentUpdatePost"("postId");

-- AddForeignKey
ALTER TABLE "RecruitmentUpdatePost" ADD CONSTRAINT "RecruitmentUpdatePost_updateId_fkey" FOREIGN KEY ("updateId") REFERENCES "RecruitmentUpdate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecruitmentUpdatePost" ADD CONSTRAINT "RecruitmentUpdatePost_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce that an explicit post link and its update share the same recruitment.
CREATE FUNCTION enforce_recruitment_update_post_same_recruitment() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    update_recruitment TEXT;
    post_recruitment TEXT;
BEGIN
    SELECT "recruitmentId" INTO update_recruitment
    FROM "RecruitmentUpdate" WHERE "id" = NEW."updateId";
    SELECT "recruitmentId" INTO post_recruitment
    FROM "Post" WHERE "id" = NEW."postId";
    IF update_recruitment IS NULL
        OR post_recruitment IS NULL
        OR update_recruitment <> post_recruitment THEN
        RAISE EXCEPTION 'RecruitmentUpdatePost requires a post and update in the same recruitment';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER recruitment_update_post_same_recruitment
BEFORE INSERT OR UPDATE ON "RecruitmentUpdatePost"
FOR EACH ROW EXECUTE FUNCTION enforce_recruitment_update_post_same_recruitment();
