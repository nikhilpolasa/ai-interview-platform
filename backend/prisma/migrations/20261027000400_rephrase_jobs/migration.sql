-- Expand job kinds without rewriting existing data or generated model fields.
ALTER TABLE "InterviewJob" DROP CONSTRAINT "InterviewJob_bounds";
ALTER TABLE "InterviewJob" ADD CONSTRAINT "InterviewJob_bounds" CHECK (
  attempts >= 0 AND epoch >= 0 AND status IN ('PENDING','RUNNING','SUCCEEDED','FAILED','CANCELLED')
  AND kind IN ('PREPARE','GENERATE','EVALUATE','ADVANCE','REPHRASE')
);
