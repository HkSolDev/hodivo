CREATE TABLE "AdDraft" (
    "authUserId" TEXT NOT NULL,
    "draftId" UUID NOT NULL,
    "creative" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdDraft_pkey" PRIMARY KEY ("authUserId", "draftId"),
    CONSTRAINT "AdDraft_authUserId_fkey" FOREIGN KEY ("authUserId")
        REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
