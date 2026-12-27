-- CreateTable
CREATE TABLE "CorporateJobTracking" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "savedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "CorporateJobTracking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CorporateJobTracking_authUserId_jobId_key" ON "CorporateJobTracking"("authUserId", "jobId");

-- AddForeignKey
ALTER TABLE "CorporateJobTracking" ADD CONSTRAINT "CorporateJobTracking_authUserId_fkey" FOREIGN KEY ("authUserId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorporateJobTracking" ADD CONSTRAINT "CorporateJobTracking_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CorporateJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

