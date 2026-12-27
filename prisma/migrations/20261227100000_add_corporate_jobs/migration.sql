-- CreateEnum
CREATE TYPE "CorporateJobField" AS ENUM ('SOFTWARE', 'DATA', 'DESIGN', 'PRODUCT', 'ENGINEERING', 'MANUFACTURING', 'CONSTRUCTION', 'SALES', 'MARKETING', 'FINANCE', 'HR', 'LEGAL', 'OPERATIONS', 'LOGISTICS', 'CUSTOMER_SUPPORT', 'HEALTHCARE', 'EDUCATION', 'RETAIL', 'HOSPITALITY', 'OTHER');

-- CreateEnum
CREATE TYPE "CorporateJobStatus" AS ENUM ('LIVE', 'EXPIRED', 'REMOVED');

-- CreateEnum
CREATE TYPE "CorporateWorkMode" AS ENUM ('ONSITE', 'HYBRID', 'REMOTE');

-- CreateEnum
CREATE TYPE "CorporateRemoteScope" AS ENUM ('WORLDWIDE', 'LIMITED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CorporateSalaryPeriod" AS ENUM ('HOUR', 'DAY', 'MONTH', 'YEAR');

-- CreateTable
CREATE TABLE "CorporateCompany" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "careersUrl" TEXT NOT NULL,
    "website" TEXT,
    "logoPath" TEXT,
    "size" TEXT,
    "countryCode" TEXT,
    "googleJobsPermitted" BOOLEAN NOT NULL DEFAULT false,
    "removalRequestedAt" TIMESTAMP(3),
    "firstFullScanAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CorporateCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorporateJob" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employerJobId" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "CorporateJobStatus" NOT NULL DEFAULT 'LIVE',
    "title" TEXT NOT NULL,
    "employerTitle" TEXT NOT NULL,
    "seoTitle" TEXT NOT NULL,
    "seoDescription" TEXT NOT NULL,
    "field" "CorporateJobField" NOT NULL,
    "role" TEXT,
    "summary" TEXT NOT NULL,
    "applyUrl" TEXT NOT NULL,
    "locationKey" TEXT NOT NULL,
    "countryCode" TEXT,
    "region" TEXT,
    "city" TEXT,
    "employmentType" TEXT,
    "workMode" "CorporateWorkMode",
    "remoteScope" "CorporateRemoteScope",
    "remoteRegions" TEXT[],
    "eligibilityQuote" TEXT,
    "visaSponsorship" BOOLEAN,
    "experienceMinYears" DOUBLE PRECISION,
    "education" TEXT,
    "mustHaveSkills" TEXT[],
    "goodToHaveSkills" TEXT[],
    "languages" TEXT[],
    "licences" TEXT[],
    "benefits" TEXT,
    "workingHours" TEXT,
    "officeDaysPerWeek" INTEGER,
    "salaryMin" DECIMAL(14,2),
    "salaryMax" DECIMAL(14,2),
    "salaryCurrency" TEXT,
    "salaryPeriod" "CorporateSalaryPeriod",
    "commission" TEXT,
    "postedDate" DATE,
    "closingDate" DATE,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failedChecks" INTEGER NOT NULL DEFAULT 0,
    "removedAt" TIMESTAMP(3),
    "contentChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "indexable" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CorporateJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CorporateCompany_slug_key" ON "CorporateCompany"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateCompany_careersUrl_key" ON "CorporateCompany"("careersUrl");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateJob_slug_key" ON "CorporateJob"("slug");

-- CreateIndex
CREATE INDEX "CorporateJob_companyId_sourceUrl_idx" ON "CorporateJob"("companyId", "sourceUrl");

-- CreateIndex
CREATE INDEX "CorporateJob_countryCode_city_idx" ON "CorporateJob"("countryCode", "city");

-- CreateIndex
CREATE INDEX "CorporateJob_status_publishedAt_idx" ON "CorporateJob"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "CorporateJob_field_status_publishedAt_idx" ON "CorporateJob"("field", "status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CorporateJob_companyId_employerJobId_locationKey_key" ON "CorporateJob"("companyId", "employerJobId", "locationKey");

-- AddForeignKey
ALTER TABLE "CorporateJob" ADD CONSTRAINT "CorporateJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CorporateCompany"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written: Prisma cannot express this without a preview feature.
CREATE UNIQUE INDEX "CorporateJob_page_without_employer_id_key"
ON "CorporateJob" ("companyId", "sourceUrl", "locationKey")
WHERE "employerJobId" IS NULL;
