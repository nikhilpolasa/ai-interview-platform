import { Router, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";
import {
  AIServiceError,
  callAIService,
} from "../lib/ai-client";

import { authContext } from "../auth/security";

export const interviewRouter = Router();

// A managed session has one policy authority. Legacy operations cannot race it.
interviewRouter.use('/:id', async (req, res, next) => {
  const session = await prisma.interview.findUnique({ where: { id: String(req.params.id), userId: authContext(res).userId }, select: { workflowManaged: true } });
  if (!session) { res.status(404).json({ message: 'Interview not found' }); return; }
  if (session.workflowManaged) { res.status(409).json({ message: 'Use durable interview commands for this session' }); return; }
  next();
});

interviewRouter.post(
  "/",
  async (req: Request, res: Response): Promise<void> => {
    const { jobTitle, resumeText } = req.body ?? {};
    const userId = authContext(res).userId;
    if (req.body && Object.hasOwn(req.body, "userId")) {
      res.status(400).json({ message: "userId must not be supplied" });
      return;
    }

    // Validate required input.
    if (
      typeof jobTitle !== "string" ||
      typeof resumeText !== "string" ||
      !jobTitle.trim() ||
      !resumeText.trim()
    ) {
      res.status(400).json({
        message: "jobTitle and resumeText are required",
      });
      return;
    }

    if (
      jobTitle.trim().length > 120 ||
      resumeText.trim().length > 50000
    ) {
      res.status(400).json({
        message: "Job title or resume text is too long",
      });
      return;
    }

    try {
      // Verify that the user exists.
      const user = await prisma.user.findUnique({
        where: { id: userId.trim() },
        select: { id: true },
      });

      if (!user) {
        res.status(404).json({
          message: "User not found",
        });
        return;
      }

      // Create a pending interview session.
      const interview = await prisma.interview.create({
        data: {
          userId: user.id,
          jobTitle: jobTitle.trim(),
          resumeText: resumeText.trim(),
        },
        select: {
          id: true,
          userId: true,
          jobTitle: true,
          status: true,
          currentPrimaryIndex: true,
          createdAt: true,
        },
      });

      res.status(201).json({
        message: "Interview created successfully",
        interview,
      });
    } catch (error) {
      console.error("Interview creation failed:", error);

      res.status(500).json({
        message: "Unable to create interview",
      });
    }
  }
);



interviewRouter.post(
  "/:id/start",
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    const interviewId = req.params.id.trim();

    if (!interviewId) {
      res.status(400).json({
        message: "Interview ID is required",
      });
      return;
    }

    try {
      // Atomically start only a PENDING interview.
      const result = await prisma.interview.updateMany({
        where: {
          id: interviewId,
          userId: authContext(res).userId,
          workflowManaged: false,
          status: "PENDING",
        },
        data: {
          status: "IN_PROGRESS",
          startedAt: new Date(),
        },
      });

      // Nothing updated: missing interview or invalid state.
      if (result.count === 0) {
        const existing = await prisma.interview.findUnique({
          where: { id: interviewId, userId: authContext(res).userId, workflowManaged: false },
          select: { id: true, status: true },
        });

        if (!existing) {
          res.status(404).json({
            message: "Interview not found",
          });
          return;
        }

        res.status(409).json({
          message: "Interview cannot be started",
          currentStatus: existing.status,
        });
        return;
      }

      const interview = await prisma.interview.findUnique({
        where: { id: interviewId, userId: authContext(res).userId, workflowManaged: false },
        select: {
          id: true,
          jobTitle: true,
          status: true,
          startedAt: true,
          currentPrimaryIndex: true,
        },
      });

      res.status(200).json({
        message: "Interview started successfully",
        interview,
      });
    } catch (error) {
      console.error("Interview start failed:", error);

      res.status(500).json({
        message: "Unable to start interview",
      });
    }
  }
);


interviewRouter.post(
  "/:id/prepare",
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    const interviewId = req.params.id.trim();
    const experienceLevel = req.body?.experienceLevel;

    const allowedLevels = [
      "student", "intern", "junior", "mid", "senior"
    ];

    if (
      typeof experienceLevel !== "string" ||
      !allowedLevels.includes(experienceLevel)
    ) {
      res.status(400).json({
        message: "Valid experienceLevel is required",
        allowedLevels,
      });
      return;
    }

    try {
      // Step 1: Load the persisted interview.
      const interview = await prisma.interview.findUnique({
        where: { id: interviewId, userId: authContext(res).userId, workflowManaged: false },
        select: {
          id: true,
          jobTitle: true,
          resumeText: true,
          status: true,
          blueprint: true,
        },
      });

      if (!interview) {
        res.status(404).json({
          message: "Interview not found",
        });
        return;
      }

      if (
        !["PENDING", "IN_PROGRESS"].includes(interview.status)
      ) {
        res.status(409).json({
          message: "Interview cannot be prepared in this state",
          currentStatus: interview.status,
        });
        return;
      }

      if (interview.blueprint !== null) {
        res.status(409).json({
          message: "Interview has already been prepared",
        });
        return;
      }

      if (interview.resumeText.trim().length < 50) {
        res.status(400).json({
          message: "Saved resume text is too short for analysis",
        });
        return;
      }

      // Step 2: Analyze the stored resume.
      const profile =
        await callAIService<Prisma.InputJsonObject>(
          "/resume/analyze",
          { text: interview.resumeText }
        );

      if (!profile || !Array.isArray(profile.skills)) {
        throw new AIServiceError(
          502,
          "AI service returned an invalid resume profile"
        );
      }

      // Step 3: Generate the interview plan.
      const blueprint =
        await callAIService<Prisma.InputJsonObject>(
          "/interview/plan",
          {
            target_role: interview.jobTitle,
            experience_level: experienceLevel,
            resume_profile: profile,
          }
        );

      if (
        !blueprint ||
        !Array.isArray(blueprint.sections) ||
        typeof blueprint.total_questions !== "number" ||
        blueprint.total_questions < 1
      ) {
        throw new AIServiceError(
          502,
          "AI service returned an invalid interview blueprint"
        );
      }

      // Install once, only while the session remains eligible. Remote calls
      // happen before this conditional write, never inside a DB transaction.
      const installed = await prisma.interview.updateMany({
        where: {
          id: interviewId,
          userId: authContext(res).userId,
          workflowManaged: false,
          status: { in: ["PENDING", "IN_PROGRESS"] },
          blueprint: { equals: Prisma.DbNull },
          currentPrimaryIndex: 0,
        },
        data: {
          resumeProfile: profile,
          blueprint,
        },
      });

      if (installed.count !== 1) {
        res.status(409).json({
          message: "Interview was already prepared or changed state",
        });
        return;
      }

      const updated = await prisma.interview.findUniqueOrThrow({
        where: { id: interviewId, userId: authContext(res).userId, workflowManaged: false },
        select: {
          id: true,
          status: true,
          blueprint: true,
          updatedAt: true,
        },
      });

      res.status(200).json({
        message: "Interview prepared successfully",
        interview: updated,
      });
    } catch (error) {
      console.error("Interview preparation failed:", error);

      if (error instanceof AIServiceError) {
        res.status(error.statusCode).json({
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        message: "Unable to prepare interview",
      });
    }
  }
);


type GeneratedQuestionResponse = {
  question: string;
  topic: string;
  section_name: string;
  difficulty: "easy" | "medium" | "hard";
};

interviewRouter.post(
  "/:id/questions/first",
  async (
    req: Request<{ id: string }>,
    res: Response
  ): Promise<void> => {
    const interviewId = req.params.id.trim();

    try {
      // 1. Load the session and its AI context.
      const interview = await prisma.interview.findUnique({
        where: { id: interviewId, userId: authContext(res).userId, workflowManaged: false },
        select: {
          id: true,
          status: true,
          resumeProfile: true,
          blueprint: true,
          currentPrimaryIndex: true,
        },
      });

      if (!interview) {
        res.status(404).json({
          message: "Interview not found",
        });
        return;
      }

      if (interview.status !== "IN_PROGRESS") {
        res.status(409).json({
          message: "Interview is not in progress",
        });
        return;
      }

      if (!interview.resumeProfile || !interview.blueprint) {
        res.status(409).json({
          message: "Prepare the interview first",
        });
        return;
      }

      if (interview.currentPrimaryIndex !== 0) {
        res.status(409).json({
          message: "The first question was already generated",
        });
        return;
      }

      const existingQuestion = await prisma.question.findFirst({
        where: { interviewId, interview: { userId: authContext(res).userId, workflowManaged: false } },
        select: { id: true },
      });

      if (existingQuestion) {
        res.status(409).json({
          message: "Interview already contains questions",
        });
        return;
      }

      // 2. Generate from the first blueprint section.
      const generated =
        await callAIService<GeneratedQuestionResponse>(
          "/interview/question",
          {
            resume_profile: interview.resumeProfile,
            blueprint: interview.blueprint,
            section_index: 0,
            previous_questions: [],
          }
        );

      // 3. Validate the AI service response.
      if (
        !generated ||
        typeof generated.question !== "string" ||
        generated.question.trim().length < 10 ||
        typeof generated.topic !== "string" ||
        !generated.topic.trim() ||
        typeof generated.section_name !== "string" ||
        !generated.section_name.trim() ||
        !["easy", "medium", "hard"].includes(
          generated.difficulty
        )
      ) {
        throw new AIServiceError(
          502,
          "AI service returned an invalid question"
        );
      }

      // 4. Save the question and advance the cursor
      // together in a database transaction.
      const question = await prisma.$transaction(
        async (tx) => {
          const updated = await tx.interview.updateMany({
            where: {
              id: interviewId,
              userId: authContext(res).userId,
              workflowManaged: false,
              status: "IN_PROGRESS",
              currentPrimaryIndex: 0,
            },
            data: {
              currentPrimaryIndex: { increment: 1 },
            },
          });

          if (updated.count !== 1) {
            return null;
          }

          const questionCount = await tx.question.count({
            where: { interviewId, interview: { userId: authContext(res).userId, workflowManaged: false } },
          });

          if (questionCount !== 0) {
            throw new Error("QUESTIONS_ALREADY_EXIST");
          }

          return tx.question.create({
            data: {
              interviewId,
              content: generated.question.trim(),
              sequence: 1,
              kind: "PRIMARY",
              topic: generated.topic,
              sectionName: generated.section_name,
              difficulty: generated.difficulty,
            },
            select: {
              id: true,
              content: true,
              sequence: true,
              kind: true,
              topic: true,
              sectionName: true,
              difficulty: true,
            },
          });
        }
      );

      if (!question) {
        res.status(409).json({
          message: "Interview has already advanced",
        });
        return;
      }

      res.status(201).json({
        message: "First question generated successfully",
        interviewId,
        question,
      });
    } catch (error) {
      console.error("First question generation failed:", error);

      if (
        error instanceof Error &&
        error.message === "QUESTIONS_ALREADY_EXIST"
      ) {
        res.status(409).json({
          message: "Interview already contains questions",
        });
        return;
      }

      if (error instanceof AIServiceError) {
        res.status(error.statusCode).json({
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        message: "Unable to generate first question",
      });
    }
  }
);


type AnswerEvaluationResponse = {
  scores: {
    technical_accuracy: number;
    completeness: number;
    reasoning: number;
    clarity: number;
  };
  total_score: number;
  strengths: string[];
  improvements: string[];
  feedback: string;
};

interviewRouter.post(
  "/:id/questions/:questionId/answer",
  async (
    req: Request<{ id: string; questionId: string }>,
    res: Response
  ): Promise<void> => {
    const { id, questionId } = req.params;
    const answer = req.body?.answer;

    // 1. Validate the submitted answer.
    if (
      typeof answer !== "string" ||
      !answer.trim() ||
      answer.trim().length > 5000
    ) {
      res.status(400).json({
        message: "Answer must contain 1 to 5000 characters",
      });
      return;
    }

    try {
      // 2. Verify the interview is active.
      const interview = await prisma.interview.findUnique({
        where: { id, userId: authContext(res).userId, workflowManaged: false },
        select: {
          status: true,
          currentPrimaryIndex: true,
        },
      });

      if (!interview) {
        res.status(404).json({
          message: "Interview not found",
        });
        return;
      }

      if (interview.status !== "IN_PROGRESS") {
        res.status(409).json({
          message: "Interview is not in progress",
        });
        return;
      }

      // 3. Load the question from this interview.
      const question = await prisma.question.findFirst({
        where: {
          id: questionId,
          interviewId: id,
          interview: { userId: authContext(res).userId, workflowManaged: false },
        },
        select: {
          id: true,
          content: true,
          topic: true,
          sectionName: true,
          difficulty: true,
          sequence: true,
          kind: true,
          answerText: true,
          score: true,
        },
      });

      if (!question) {
        res.status(404).json({
          message: "Question not found in interview",
        });
        return;
      }

      if (question.answerText !== null) {
        res.status(409).json({
          message: "Question has already been answered",
        });
        return;
      }

      // This milestone handles the current primary question.
      if (
        question.kind !== "PRIMARY" ||
        question.sequence !== interview.currentPrimaryIndex
      ) {
        res.status(409).json({
          message: "Question is not the current primary question",
        });
        return;
      }

      if (
        !question.topic ||
        !question.sectionName ||
        !["easy", "medium", "hard"].includes(
          question.difficulty ?? ""
        )
      ) {
        res.status(409).json({
          message: "Question metadata is incomplete",
        });
        return;
      }

      // 4. Ask FastAPI to evaluate the answer.
      const evaluation =
        await callAIService<AnswerEvaluationResponse>(
          "/interview/evaluate",
          {
            question: {
              question: question.content,
              topic: question.topic,
              section_name: question.sectionName,
              difficulty: question.difficulty,
            },
            answer: answer.trim(),
          }
        );

      // 5. Verify the scoring contract.
      const scores = evaluation?.scores;

      const withinRange = (
        value: unknown,
        max: number
      ): boolean =>
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= max;

      if (
        !scores ||
        !withinRange(scores.technical_accuracy, 4) ||
        !withinRange(scores.completeness, 3) ||
        !withinRange(scores.reasoning, 2) ||
        !withinRange(scores.clarity, 1) ||
        !withinRange(evaluation.total_score, 10) ||
        evaluation.total_score !==
          scores.technical_accuracy +
          scores.completeness +
          scores.reasoning +
          scores.clarity ||
        !Array.isArray(evaluation.strengths) ||
        !evaluation.strengths.every(
          (item) => typeof item === "string"
        ) ||
        !Array.isArray(evaluation.improvements) ||
        !evaluation.improvements.every(
          (item) => typeof item === "string"
        ) ||
        typeof evaluation.feedback !== "string" ||
        evaluation.feedback.trim().length < 10
      ) {
        throw new AIServiceError(
          502,
          "AI service returned an invalid evaluation"
        );
      }

      // 6. Save the answer and evaluation together.
      // The conditional update prevents overwriting an answer.
      const updated = await prisma.$transaction(async (tx) => {
        // Lock/recheck the session after the remote evaluation. This serializes
        // the answer write with session changes and protects against stale work.
        const active = await tx.interview.updateMany({
          where: {
            id,
            userId: authContext(res).userId,
            workflowManaged: false,
            status: "IN_PROGRESS",
            currentPrimaryIndex: interview.currentPrimaryIndex,
          },
          data: { currentPrimaryIndex: interview.currentPrimaryIndex },
        });
        if (active.count !== 1) return { count: 0 };

        return tx.question.updateMany({
          where: {
            id: questionId,
            interviewId: id,
            interview: { userId: authContext(res).userId, workflowManaged: false },
            answerText: null,
            score: null,
          },
          data: {
            answerText: answer.trim(),
            score: evaluation.total_score,
            feedback: evaluation.feedback,
            evaluation:
              evaluation as unknown as Prisma.InputJsonValue,
          },
        });
      });

      if (updated.count !== 1) {
        res.status(409).json({
          message: "Question was already evaluated or interview changed state",
        });
        return;
      }

      res.status(200).json({
        message: "Answer evaluated successfully",
        questionId,
        evaluation,
      });
    } catch (error) {
      console.error("Answer evaluation failed:", error);

      if (error instanceof AIServiceError) {
        res.status(error.statusCode).json({
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        message: "Unable to evaluate answer",
      });
    }
  }
);


type AdaptiveDecisionResponse = {
  action: "advance" | "follow_up" | "clarify";
  reason: string;
  focus_area: string | null;
};

interviewRouter.post(
  "/:id/questions/:questionId/decision",
  async (
    req: Request<{ id: string; questionId: string }>,
    res: Response
  ): Promise<void> => {
    const { id, questionId } = req.params;

    try {
      // 1. Verify the interview is active.
      const interview = await prisma.interview.findUnique({
        where: { id, userId: authContext(res).userId, workflowManaged: false },
        select: { status: true },
      });

      if (!interview) {
        res.status(404).json({
          message: "Interview not found",
        });
        return;
      }

      if (interview.status !== "IN_PROGRESS") {
        res.status(409).json({
          message: "Interview is not in progress",
        });
        return;
      }

      // 2. Load the saved question and evaluation.
      const question = await prisma.question.findFirst({
        where: {
          id: questionId,
          interviewId: id,
          interview: { userId: authContext(res).userId, workflowManaged: false },
        },
        select: {
          id: true,
          kind: true,
          answerText: true,
          evaluation: true,
        },
      });

      if (!question) {
        res.status(404).json({
          message: "Question not found",
        });
        return;
      }

      if (question.kind !== "PRIMARY") {
        res.status(409).json({
          message: "This endpoint currently supports primary questions",
        });
        return;
      }

      if (
        !question.answerText ||
        question.evaluation === null
      ) {
        res.status(409).json({
          message: "Question must be evaluated first",
        });
        return;
      }

      // 3. Count follow-ups already stored.
      const followupsUsed = await prisma.question.count({
        where: {
          interviewId: id,
          interview: { userId: authContext(res).userId, workflowManaged: false },
          parentQuestionId: questionId,
        },
      });

      // 4. Ask our deterministic Python engine.
      const decision =
        await callAIService<AdaptiveDecisionResponse>(
          "/interview/next-action",
          {
            evaluation: question.evaluation,
            followups_used: followupsUsed,
            max_followups: 1,
          }
        );

      // 5. Validate the response.
      if (
        !decision ||
        !["advance", "follow_up", "clarify"].includes(
          decision.action
        ) ||
        typeof decision.reason !== "string" ||
        decision.reason.trim().length < 5 ||
        !(
          decision.focus_area === null ||
          typeof decision.focus_area === "string"
        )
      ) {
        throw new AIServiceError(
          502,
          "AI service returned an invalid decision"
        );
      }

      res.status(200).json({
        message: "Adaptive decision calculated",
        questionId,
        followupsUsed,
        decision,
      });
    } catch (error) {
      console.error("Adaptive decision failed:", error);

      if (error instanceof AIServiceError) {
        res.status(error.statusCode).json({
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        message: "Unable to calculate adaptive decision",
      });
    }
  }
);
