ALTER TABLE "PreparationDocument" ADD COLUMN "filename" TEXT;

CREATE TABLE "PreparationPreference" (
    "ownerId" TEXT NOT NULL,
    "resumeVersionId" TEXT,
    "onboardingPending" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "PreparationPreference_pkey" PRIMARY KEY ("ownerId"),
    CONSTRAINT "PreparationPreference_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PreparationPreference_resumeVersionId_ownerId_fkey" FOREIGN KEY ("resumeVersionId", "ownerId") REFERENCES "PreparationVersion"("id", "ownerId") ON DELETE NO ACTION ON UPDATE NO ACTION
);
