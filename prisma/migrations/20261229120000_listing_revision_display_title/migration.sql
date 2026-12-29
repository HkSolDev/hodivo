-- Job cards show display_title and locations, so cached lists must refresh when
-- they or officialPostedDate change.
DROP TRIGGER jobs_listing_post_update ON "Post";

CREATE TRIGGER jobs_listing_post_update
AFTER UPDATE ON "Post"
FOR EACH ROW WHEN (
    ROW(OLD.id, OLD."sourceId", OLD."postName", OLD.organization, OLD."postGroup",
        OLD."payLevel", OLD.vacancies, OLD."applicationLastDate", OLD."ageAsOnDate",
        OLD."minAge", OLD."maxAge", OLD."educationRequired", OLD."minEducationLevel",
        OLD."minMarksPercent", OLD."publishedAt", OLD."officialPostedDate",
        OLD."reviewedDetails" -> 'employment_type',
        OLD."reviewedDetails" -> 'display_title', OLD."reviewedDetails" -> 'locations')
    IS DISTINCT FROM
    ROW(NEW.id, NEW."sourceId", NEW."postName", NEW.organization, NEW."postGroup",
        NEW."payLevel", NEW.vacancies, NEW."applicationLastDate", NEW."ageAsOnDate",
        NEW."minAge", NEW."maxAge", NEW."educationRequired", NEW."minEducationLevel",
        NEW."minMarksPercent", NEW."publishedAt", NEW."officialPostedDate",
        NEW."reviewedDetails" -> 'employment_type',
        NEW."reviewedDetails" -> 'display_title', NEW."reviewedDetails" -> 'locations')
) EXECUTE FUNCTION advance_jobs_listing_revision();
