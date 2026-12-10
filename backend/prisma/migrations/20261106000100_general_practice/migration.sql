-- Permit explicitly marked general practice without changing historical snapshots or associations.
-- Install/validate the replacement before removing the original constraint, atomically.
BEGIN;
ALTER TABLE "InterviewPreparation" ADD CONSTRAINT "preparation_source_or_general_practice"
 CHECK ("resumeVersionId" IS NOT NULL OR "jdVersionId" IS NOT NULL
        OR snapshot @> '{"generalPractice":true}'::jsonb) NOT VALID;
ALTER TABLE "InterviewPreparation" VALIDATE CONSTRAINT "preparation_source_or_general_practice";
ALTER TABLE "InterviewPreparation" DROP CONSTRAINT "InterviewPreparation_check";
COMMIT;
