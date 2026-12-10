-- Additive opt-in workflow. Do not reinterpret or modify legacy session/question data.
ALTER TABLE "Interview" ADD COLUMN "workflowManaged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "workflowVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "workflowEpoch" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "workflowPhase" TEXT NOT NULL DEFAULT 'IDLE',
ADD COLUMN "eventSequence" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "currentQuestionId" TEXT,
ADD COLUMN "pendingJobId" TEXT,
ADD COLUMN "durationSeconds" INTEGER NOT NULL DEFAULT 1800,
ADD COLUMN "activeElapsedMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "responseStartedAt" TIMESTAMP(3),
ADD COLUMN "maxFollowups" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "finishRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "summary" JSONB;
CREATE UNIQUE INDEX "Interview_id_userId_key" ON "Interview"(id,"userId");
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_workflow_bounds" CHECK (
  "workflowVersion" >= 0 AND "workflowEpoch" >= 0 AND "eventSequence" >= 0 AND "activeElapsedMs" >= 0
  AND "durationSeconds" BETWEEN 600 AND 5400 AND "maxFollowups" BETWEEN 0 AND 2
);
ALTER TABLE "Question" ADD COLUMN "workflowPrimaryIndex" INTEGER,
ADD COLUMN "sectionIndex" INTEGER, ADD COLUMN "rootPrimaryId" TEXT, ADD COLUMN "decision" JSONB;
ALTER TABLE "Question" ADD CONSTRAINT "Question_workflow_metadata" CHECK (
  "workflowPrimaryIndex" IS NULL OR ("workflowPrimaryIndex" > 0 AND sequence IS NOT NULL AND "sectionIndex" IS NOT NULL AND "sectionIndex" >= 0)
);
CREATE TABLE "InterviewCommand" (
  id TEXT PRIMARY KEY, "interviewId" TEXT NOT NULL, "ownerId" TEXT NOT NULL,
  key TEXT NOT NULL, "requestHash" TEXT NOT NULL, type TEXT NOT NULL, "httpStatus" INTEGER NOT NULL,
  result JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  CONSTRAINT "InterviewCommand_interviewId_ownerId_fkey" FOREIGN KEY ("interviewId","ownerId") REFERENCES "Interview"(id,"userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InterviewCommand_interviewId_key_key" ON "InterviewCommand"("interviewId",key);
CREATE TABLE "InterviewJob" (
  id TEXT PRIMARY KEY, "interviewId" TEXT NOT NULL, "ownerId" TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', input JSONB NOT NULL, epoch INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, "availableAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3), "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP), "completedAt" TIMESTAMP(3),
  CONSTRAINT "InterviewJob_interviewId_ownerId_fkey" FOREIGN KEY ("interviewId","ownerId") REFERENCES "Interview"(id,"userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InterviewJob_bounds" CHECK (attempts >= 0 AND epoch >= 0 AND status IN ('PENDING','RUNNING','SUCCEEDED','FAILED','CANCELLED') AND kind IN ('PREPARE','GENERATE','EVALUATE','ADVANCE'))
);
CREATE INDEX "InterviewJob_status_availableAt_idx" ON "InterviewJob"(status,"availableAt");
CREATE TABLE "InterviewEvent" (
  id TEXT PRIMARY KEY, "interviewId" TEXT NOT NULL, sequence INTEGER NOT NULL,
  type TEXT NOT NULL, payload JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  CONSTRAINT "InterviewEvent_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InterviewEvent_interviewId_sequence_key" ON "InterviewEvent"("interviewId",sequence);
