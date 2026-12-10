-- Additive library/version bindings. No existing interview/user content is rewritten.
CREATE TABLE "PreparationDocument" (
 id TEXT PRIMARY KEY, "ownerId" TEXT NOT NULL REFERENCES "User"(id), kind TEXT NOT NULL CHECK(kind IN ('RESUME','JD')),
 "uploadKey" TEXT NOT NULL, "inputHash" TEXT NOT NULL, bytes BYTEA,
 "expiresAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC',NOW()), "deletedAt" TIMESTAMP(3),
 UNIQUE(id,"ownerId"), UNIQUE("ownerId","uploadKey"), CHECK(bytes IS NULL OR octet_length(bytes)<=5242880)
);
CREATE INDEX "PreparationDocument_ownerId_createdAt_idx" ON "PreparationDocument"("ownerId","createdAt");
CREATE TABLE "PreparationVersion" (
 id TEXT PRIMARY KEY, "documentId" TEXT NOT NULL, "ownerId" TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 "editKey" TEXT NOT NULL, "inputHash" TEXT NOT NULL, "sourceText" TEXT CHECK(length("sourceText")<=50000), profile JSONB, claims JSONB,
 confirmed BOOLEAN NOT NULL DEFAULT false, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RUNNING','READY','FAILED','DELETED')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3), "availableAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC',NOW()),
 "retryCount" INTEGER NOT NULL DEFAULT 0 CHECK("retryCount" BETWEEN 0 AND 3),
 "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3), "errorCode" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC',NOW()),
 FOREIGN KEY("documentId","ownerId") REFERENCES "PreparationDocument"(id,"ownerId"),
 UNIQUE(id,"ownerId"), UNIQUE("documentId",revision), UNIQUE("documentId","editKey")
);
CREATE INDEX "PreparationVersion_status_availableAt_idx" ON "PreparationVersion"(status,"availableAt");
CREATE TABLE "InterviewPreparation" (
 "interviewId" TEXT PRIMARY KEY, "ownerId" TEXT NOT NULL, "creationKey" TEXT NOT NULL, "inputHash" TEXT NOT NULL,
 "resumeVersionId" TEXT, "jdVersionId" TEXT, snapshot JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC',NOW()), UNIQUE("interviewId","ownerId"),
 FOREIGN KEY("interviewId","ownerId") REFERENCES "Interview"(id,"userId"),
 FOREIGN KEY("resumeVersionId","ownerId") REFERENCES "PreparationVersion"(id,"ownerId"),
 FOREIGN KEY("jdVersionId","ownerId") REFERENCES "PreparationVersion"(id,"ownerId"), UNIQUE("ownerId","creationKey"),
 CHECK("resumeVersionId" IS NOT NULL OR "jdVersionId" IS NOT NULL)
);
CREATE FUNCTION protect_preparation_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Interview preparation snapshots are immutable'; END $$;
CREATE TRIGGER immutable_preparation BEFORE UPDATE ON "InterviewPreparation" FOR EACH ROW EXECUTE FUNCTION protect_preparation_snapshot();
CREATE FUNCTION protect_ready_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status='READY' AND NOT (NEW.status='DELETED' AND NEW."sourceText" IS NULL AND NEW.profile IS NULL AND NEW.claims IS NULL AND NOT NEW.confirmed) THEN
  RAISE EXCEPTION 'Ready profile versions are immutable; create a revision';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_ready_profile BEFORE UPDATE ON "PreparationVersion" FOR EACH ROW EXECUTE FUNCTION protect_ready_profile();
CREATE FUNCTION protect_completion_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status IN ('COMPLETED','ABORTED') AND OLD.summary IS NOT NULL AND NEW.summary IS DISTINCT FROM OLD.summary THEN
  RAISE EXCEPTION 'Completion reports are immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_completion_report BEFORE UPDATE ON "Interview" FOR EACH ROW EXECUTE FUNCTION protect_completion_report();
