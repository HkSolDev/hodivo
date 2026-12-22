ALTER TABLE "MockQuestion"
  ADD COLUMN "questionType" TEXT NOT NULL DEFAULT 'single-choice',
  ADD COLUMN "natMin" DOUBLE PRECISION,
  ADD COLUMN "natMax" DOUBLE PRECISION;

UPDATE "MockQuestion"
SET "questionType" = 'multi-select'
WHERE cardinality("correctOptionIds") > 0
  AND "answerMatchMode" = 'exact';

ALTER TABLE "MockQuestion"
  ADD CONSTRAINT "MockQuestion_questionType_check"
  CHECK ("questionType" IN ('single-choice', 'multi-select', 'nat'));

ALTER TABLE "MockQuestion"
  ADD CONSTRAINT "MockQuestion_nat_bounds_check"
  CHECK (
    (
      "questionType" = 'nat'
      AND "natMin" IS NOT NULL
      AND "natMax" IS NOT NULL
      AND "natMin" NOT IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
      AND "natMax" NOT IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
      AND "natMin" <= "natMax"
      AND "correctOptionId" = ''
      AND cardinality("correctOptionIds") = 0
      AND "answerMatchMode" = 'exact'
    )
    OR (
      "questionType" <> 'nat'
      AND "natMin" IS NULL
      AND "natMax" IS NULL
    )
  );
