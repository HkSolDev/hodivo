DROP TRIGGER exam_paper_cache_revision_paper ON "ExamPaper";

CREATE TRIGGER exam_paper_cache_revision_paper
AFTER INSERT OR DELETE OR TRUNCATE ON "ExamPaper"
FOR EACH STATEMENT EXECUTE FUNCTION advance_exam_paper_cache_revision();

-- An ON DELETE SET NULL action also issues an UPDATE when no papers match.
CREATE FUNCTION advance_exam_paper_cache_revision_after_update() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM updated_papers) THEN
        UPDATE "ExamPaperCacheRevision" SET "revision" = gen_random_uuid() WHERE "singleton";
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER exam_paper_cache_revision_paper_update
AFTER UPDATE ON "ExamPaper"
REFERENCING NEW TABLE AS updated_papers
FOR EACH STATEMENT EXECUTE FUNCTION advance_exam_paper_cache_revision_after_update();
