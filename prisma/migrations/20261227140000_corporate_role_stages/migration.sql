-- CreateEnum
CREATE TYPE "CorporateTier" AS ENUM ('START', 'CORE', 'DEEP');

-- CreateEnum
CREATE TYPE "CorporateLinkType" AS ENUM ('COURSE', 'READ', 'REPO', 'DOCS');

-- DropForeignKey
ALTER TABLE "CorporatePrepVideo" DROP CONSTRAINT "CorporatePrepVideo_roleId_fkey";

-- DropTable
DROP TABLE "CorporatePrepVideo";

-- DropEnum
DROP TYPE "CorporateVideoStage";

-- CreateTable
CREATE TABLE "CorporateRoleStage" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "whyItMatters" TEXT NOT NULL,
    "skills" TEXT[],
    "checkpoint" TEXT,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "CorporateRoleStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorporateVideo" (
    "id" TEXT NOT NULL,
    "youtubeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "channelTitle" TEXT NOT NULL,
    "thumbnailUrl" TEXT NOT NULL,
    "language" TEXT,
    "durationSeconds" INTEGER,
    "refreshedAt" TIMESTAMP(3) NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorporateVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorporateStageVideo" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "why" TEXT NOT NULL,
    "tier" "CorporateTier" NOT NULL,
    "position" INTEGER NOT NULL,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "CorporateStageVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorporateStageLink" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "type" "CorporateLinkType" NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "why" TEXT NOT NULL,
    "tier" "CorporateTier" NOT NULL,
    "position" INTEGER NOT NULL,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "CorporateStageLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CorporateRoleStage_roleId_key_key" ON "CorporateRoleStage"("roleId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateVideo_youtubeId_key" ON "CorporateVideo"("youtubeId");

-- CreateIndex
CREATE INDEX "CorporateStageVideo_videoId_idx" ON "CorporateStageVideo"("videoId");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateStageVideo_stageId_videoId_key" ON "CorporateStageVideo"("stageId", "videoId");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateStageLink_stageId_url_key" ON "CorporateStageLink"("stageId", "url");

-- AddForeignKey
ALTER TABLE "CorporateRoleStage" ADD CONSTRAINT "CorporateRoleStage_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "CorporateRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorporateStageVideo" ADD CONSTRAINT "CorporateStageVideo_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "CorporateRoleStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorporateStageVideo" ADD CONSTRAINT "CorporateStageVideo_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "CorporateVideo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorporateStageLink" ADD CONSTRAINT "CorporateStageLink_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "CorporateRoleStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

