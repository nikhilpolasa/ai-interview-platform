/*
  Warnings:

  - A unique constraint covering the columns `[interviewId,sequence]` on the table `Question` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "blueprint" JSONB,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "currentPrimaryIndex" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resumeProfile" JSONB,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "difficulty" TEXT,
ADD COLUMN     "evaluation" JSONB,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'PRIMARY',
ADD COLUMN     "parentQuestionId" TEXT,
ADD COLUMN     "sectionName" TEXT,
ADD COLUMN     "sequence" INTEGER,
ADD COLUMN     "topic" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Question_interviewId_sequence_key" ON "Question"("interviewId", "sequence");

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_parentQuestionId_fkey" FOREIGN KEY ("parentQuestionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;
