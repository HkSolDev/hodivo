-- CreateEnum
CREATE TYPE "CorporateVideoStage" AS ENUM ('SCREENING', 'SKILLS_TEST', 'INTERVIEW', 'FINAL_ROUND');

-- AlterTable
ALTER TABLE "CorporateJob" DROP COLUMN "role",
ADD COLUMN     "roleId" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "CorporateRole" (
    "id" TEXT NOT NULL,
    "field" "CorporateJobField" NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "CorporateRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorporatePrepVideo" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "stage" "CorporateVideoStage" NOT NULL,
    "youtubeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "channelTitle" TEXT NOT NULL,
    "thumbnailUrl" TEXT NOT NULL,
    "language" TEXT,
    "durationSeconds" INTEGER,
    "refreshedAt" TIMESTAMP(3) NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorporatePrepVideo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CorporateRole_field_key_key" ON "CorporateRole"("field", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CorporatePrepVideo_roleId_stage_youtubeId_key" ON "CorporatePrepVideo"("roleId", "stage", "youtubeId");

-- AddForeignKey
ALTER TABLE "CorporateJob" ADD CONSTRAINT "CorporateJob_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "CorporateRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorporatePrepVideo" ADD CONSTRAINT "CorporatePrepVideo_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "CorporateRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

