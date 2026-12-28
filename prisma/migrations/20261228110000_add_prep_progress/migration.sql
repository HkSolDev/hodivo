CREATE TABLE "PrepProgress" (
    "authUserId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PrepProgress_pkey" PRIMARY KEY ("authUserId", "courseId", "itemId"),
    CONSTRAINT "PrepProgress_authUserId_fkey" FOREIGN KEY ("authUserId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
