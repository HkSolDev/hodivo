-- CreateEnum
CREATE TYPE "NotificationOutboxEventType" AS ENUM (
    'JOB_PUBLISHED',
    'PAPER_PUBLISHED',
    'ANSWER_KEY_PUBLISHED',
    'ADMIT_CARD_PUBLISHED',
    'RESULT_PUBLISHED',
    'CITY_DETAILS_PUBLISHED'
);

-- CreateEnum
CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'DISPATCHED', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "NotificationOutboxEvent" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "paperId" TEXT,
    "noticeId" TEXT,
    "eventType" "NotificationOutboxEventType" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fanoutCompletedAt" TIMESTAMP(3),

    CONSTRAINT "NotificationOutboxEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationOutboxEvent_source_check" CHECK (
        (
            "eventType" = 'JOB_PUBLISHED'
            AND "postId" IS NOT NULL
            AND "paperId" IS NULL
            AND "noticeId" IS NULL
        )
        OR (
            "eventType" IN ('PAPER_PUBLISHED', 'ANSWER_KEY_PUBLISHED')
            AND "postId" IS NULL
            AND "paperId" IS NOT NULL
            AND "noticeId" IS NULL
        )
        OR (
            "eventType" IN ('ADMIT_CARD_PUBLISHED', 'RESULT_PUBLISHED', 'CITY_DETAILS_PUBLISHED')
            AND "postId" IS NULL
            AND "paperId" IS NULL
            AND "noticeId" IS NOT NULL
        )
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationOutboxEvent_dedupeKey_key" ON "NotificationOutboxEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_status_createdAt_idx" ON "NotificationOutboxEvent"("status", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_postId_idx" ON "NotificationOutboxEvent"("postId");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_paperId_idx" ON "NotificationOutboxEvent"("paperId");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_noticeId_idx" ON "NotificationOutboxEvent"("noticeId");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_fanoutCompletedAt_idx" ON "NotificationOutboxEvent"("fanoutCompletedAt");

-- AddForeignKey
ALTER TABLE "NotificationOutboxEvent" ADD CONSTRAINT "NotificationOutboxEvent_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationOutboxEvent" ADD CONSTRAINT "NotificationOutboxEvent_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "ExamPaper"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationOutboxEvent" ADD CONSTRAINT "NotificationOutboxEvent_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "RecruitmentUpdate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
