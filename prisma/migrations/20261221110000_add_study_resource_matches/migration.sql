CREATE TABLE "StudyResourceMatch" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "examKey" TEXT NOT NULL,
    "stage" TEXT,
    "subject" TEXT,
    "language" TEXT,
    "paperSlug" TEXT,
    "reason" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudyResourceMatch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StudyResourceMatch_resourceId_fkey" FOREIGN KEY ("resourceId")
        REFERENCES "StudyResource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "StudyResourceMatch_examKey_position_idx"
    ON "StudyResourceMatch"("examKey", "position");

CREATE INDEX "StudyResourceMatch_resourceId_idx"
    ON "StudyResourceMatch"("resourceId");

-- A missing qualifier represents the same broad scope across repeated imports.
CREATE UNIQUE INDEX "StudyResourceMatch_resource_scope_key"
    ON "StudyResourceMatch"("resourceId", "examKey", "stage", "subject", "language", "paperSlug")
    NULLS NOT DISTINCT;
