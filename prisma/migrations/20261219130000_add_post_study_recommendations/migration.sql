-- CreateTable
CREATE TABLE "StudyResource" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "internalPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudyResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyResourceProvider" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "StudyResourceProvider_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "StudyResourceOffer" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "providerKey" TEXT NOT NULL,
    "offerKey" TEXT NOT NULL,
    "productId" TEXT,
    "searchQuery" TEXT,
    "destinationUrl" TEXT NOT NULL,
    "priceMinor" INTEGER,
    "currency" CHAR(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudyResourceOffer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StudyResourceOffer_one_destination_kind_check"
      CHECK (num_nonnulls("productId", "searchQuery") = 1),
    CONSTRAINT "StudyResourceOffer_price_currency_check"
      CHECK (
        ("priceMinor" IS NULL AND "currency" IS NULL)
        OR ("priceMinor" IS NOT NULL AND "priceMinor" >= 0 AND "currency" IS NOT NULL)
      )
);

-- CreateTable
CREATE TABLE "PostStudyRecommendation" (
    "postId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PostStudyRecommendation_pkey" PRIMARY KEY ("postId","resourceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyResource_internalPath_key" ON "StudyResource"("internalPath");

-- CreateIndex
CREATE INDEX "StudyResourceOffer_resourceId_idx" ON "StudyResourceOffer"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyResourceOffer_providerKey_offerKey_key" ON "StudyResourceOffer"("providerKey", "offerKey");

-- CreateIndex
CREATE INDEX "PostStudyRecommendation_postId_position_idx" ON "PostStudyRecommendation"("postId", "position");

-- CreateIndex
CREATE INDEX "PostStudyRecommendation_resourceId_idx" ON "PostStudyRecommendation"("resourceId");

-- AddForeignKey
ALTER TABLE "StudyResourceOffer" ADD CONSTRAINT "StudyResourceOffer_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "StudyResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyResourceOffer" ADD CONSTRAINT "StudyResourceOffer_providerKey_fkey" FOREIGN KEY ("providerKey") REFERENCES "StudyResourceProvider"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostStudyRecommendation" ADD CONSTRAINT "PostStudyRecommendation_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostStudyRecommendation" ADD CONSTRAINT "PostStudyRecommendation_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "StudyResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
