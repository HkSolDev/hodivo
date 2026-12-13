-- CreateTable
CREATE TABLE "AppliedJob" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppliedJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppliedJob_authUserId_appliedAt_idx" ON "AppliedJob"("authUserId", "appliedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AppliedJob_authUserId_postId_key" ON "AppliedJob"("authUserId", "postId");

-- AddForeignKey
ALTER TABLE "AppliedJob" ADD CONSTRAINT "AppliedJob_authUserId_fkey" FOREIGN KEY ("authUserId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppliedJob" ADD CONSTRAINT "AppliedJob_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
