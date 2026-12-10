-- Existing identities, credentials, sessions and interview data are preserved.
-- Existing credentialed users are grandfathered; only new registrations require verification.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN "emailVerificationRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "credentialVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "mailTokenSequence" INTEGER NOT NULL DEFAULT 0;
CREATE TYPE "AccountEmailPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');
CREATE TYPE "AccountMailStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'IGNORED');
CREATE TABLE "AccountMailJob" (
  "id" TEXT PRIMARY KEY, "userId" TEXT, "purpose" "AccountEmailPurpose" NOT NULL,
  "credentialVersion" INTEGER, "status" "AccountMailStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0, "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "completedAt" TIMESTAMP(3), "failureCode" TEXT,
  CONSTRAINT "AccountMailJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "AccountEmailToken" (
  "tokenHash" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "purpose" "AccountEmailPurpose" NOT NULL,
  "jobId" TEXT NOT NULL UNIQUE, "credentialVersion" INTEGER NOT NULL, "sequence" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL,
  "deliveredAt" TIMESTAMP(3), "usedAt" TIMESTAMP(3), "revokedAt" TIMESTAMP(3),
  CONSTRAINT "AccountEmailToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccountEmailToken_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "AccountMailJob"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "LegacyRecoveryReview" (
  "id" TEXT PRIMARY KEY, "emailHash" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'REQUIRES_MANUAL_VERIFICATION'
);
CREATE INDEX "AccountMailJob_status_createdAt_idx" ON "AccountMailJob"("status", "createdAt");
CREATE INDEX "AccountMailJob_userId_createdAt_idx" ON "AccountMailJob"("userId", "createdAt");
CREATE INDEX "AccountEmailToken_userId_purpose_idx" ON "AccountEmailToken"("userId", "purpose");
CREATE INDEX "AccountEmailToken_expiresAt_idx" ON "AccountEmailToken"("expiresAt");
CREATE INDEX "LegacyRecoveryReview_createdAt_idx" ON "LegacyRecoveryReview"("createdAt");
