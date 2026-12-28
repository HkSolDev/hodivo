CREATE TABLE "GovernmentPrepTrack" (
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "names" JSONB NOT NULL,
    "country" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "exam" TEXT,
    "branch" TEXT,
    "level" "EducationLevel" NOT NULL,
    "aliases" TEXT[] NOT NULL,
    "published" BOOLEAN NOT NULL,
    "syllabusYear" INTEGER NOT NULL,
    "syllabusUrl" TEXT NOT NULL,
    "checkedOn" DATE NOT NULL,
    "practiceExamKey" TEXT,
    "paperExamKey" TEXT,
    "orderNote" TEXT NOT NULL,

    CONSTRAINT "GovernmentPrepTrack_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovernmentPrepSubject" (
    "id" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "marks" INTEGER,
    "needs" TEXT[] NOT NULL,
    "syllabusUrl" TEXT NOT NULL,
    "practiceSections" TEXT[] NOT NULL,
    "reading" JSONB NOT NULL,

    CONSTRAINT "GovernmentPrepSubject_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovernmentPrepTopic" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "official" TEXT,
    "practice" TEXT[] NOT NULL,
    "reading" JSONB NOT NULL,
    "notes" JSONB,

    CONSTRAINT "GovernmentPrepTopic_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GovernmentPrepVideo" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT,
    "topicId" TEXT,
    "position" INTEGER NOT NULL,
    "youtubeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "GovernmentPrepVideo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GovernmentPrepVideo_one_parent" CHECK (("subjectId" IS NULL) <> ("topicId" IS NULL))
);

CREATE UNIQUE INDEX "GovernmentPrepSubject_trackId_key_key" ON "GovernmentPrepSubject"("trackId", "key");
CREATE UNIQUE INDEX "GovernmentPrepTopic_subjectId_key_key" ON "GovernmentPrepTopic"("subjectId", "key");
CREATE UNIQUE INDEX "GovernmentPrepVideo_subjectId_youtubeId_key" ON "GovernmentPrepVideo"("subjectId", "youtubeId");
CREATE UNIQUE INDEX "GovernmentPrepVideo_topicId_youtubeId_key" ON "GovernmentPrepVideo"("topicId", "youtubeId");

ALTER TABLE "GovernmentPrepSubject" ADD CONSTRAINT "GovernmentPrepSubject_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "GovernmentPrepTrack"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GovernmentPrepTopic" ADD CONSTRAINT "GovernmentPrepTopic_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "GovernmentPrepSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GovernmentPrepVideo" ADD CONSTRAINT "GovernmentPrepVideo_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "GovernmentPrepSubject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GovernmentPrepVideo" ADD CONSTRAINT "GovernmentPrepVideo_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "GovernmentPrepTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
