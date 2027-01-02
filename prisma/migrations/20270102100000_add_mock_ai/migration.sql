-- CreateEnum
CREATE TYPE "MockExplanationStatus" AS ENUM ('WRITING', 'SHOWN', 'PRIVATE', 'HIDDEN', 'DISPUTED', 'FAILED');

-- CreateTable
CREATE TABLE "MockExplanation" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "variant" INTEGER NOT NULL,
    "status" "MockExplanationStatus" NOT NULL DEFAULT 'WRITING',
    "ownerUserId" TEXT NOT NULL,
    "content" JSONB,
    "model" TEXT NOT NULL,
    "promptVersion" INTEGER NOT NULL,
    "upCount" INTEGER NOT NULL DEFAULT 0,
    "downCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockExplanation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MockExplanationVote" (
    "explanationId" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "reason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockExplanationVote_pkey" PRIMARY KEY ("explanationId","authUserId")
);

-- CreateTable
CREATE TABLE "MockChatMessage" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MockChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MockExplanation_questionId_fingerprint_language_variant_key" ON "MockExplanation"("questionId", "fingerprint", "language", "variant");

-- CreateIndex
CREATE INDEX "MockChatMessage_authUserId_questionId_createdAt_idx" ON "MockChatMessage"("authUserId", "questionId", "createdAt");

-- AddForeignKey
ALTER TABLE "MockExplanationVote" ADD CONSTRAINT "MockExplanationVote_explanationId_fkey" FOREIGN KEY ("explanationId") REFERENCES "MockExplanation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

