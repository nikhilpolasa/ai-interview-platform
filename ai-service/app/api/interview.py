
from app.schemas.follow_up import FollowUpGenerationRequest
from app.services.follow_up_generator import generate_follow_up_question

from app.schemas.adaptive import (
    AdaptiveDecisionRequest,
    AdaptiveDecision,
)

from app.services.adaptive_engine import decide_next_action

from app.schemas.evaluation import (
    AnswerEvaluationRequest,
    AnswerEvaluationResult,
)

from app.services.answer_evaluator import evaluate_answer

import logging

from fastapi import APIRouter, HTTPException

from app.schemas.interview import (
    InterviewPlanRequest,
    InterviewBlueprint,
)

from app.schemas.question import (
    QuestionGenerationRequest,
    GeneratedQuestion,
)

from app.services.interview_planner import create_interview_plan
from app.services.question_generator import generate_question


router = APIRouter(
    prefix="/interview",
    tags=["Interview"]
)

logger = logging.getLogger(__name__)


@router.post("/plan", response_model=InterviewBlueprint)
def generate_interview_plan(request: InterviewPlanRequest):
    return create_interview_plan(request)


@router.post("/question", response_model=GeneratedQuestion)
def generate_interview_question(
    request: QuestionGenerationRequest
):
    try:
        return generate_question(request)

    except IndexError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except Exception:
        logger.exception("Question generation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to generate interview question",
        )


@router.post(
    "/evaluate",
    response_model=AnswerEvaluationResult
)
def evaluate_interview_answer(
    request: AnswerEvaluationRequest
):
    # Reject blank answers before calling Gemini.
    if not request.answer.strip():
        raise HTTPException(
            status_code=422,
            detail="Answer cannot be empty",
        )

    try:
        return evaluate_answer(request)

    except Exception:
        logger.exception("Answer evaluation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to evaluate answer",
        )


@router.post(
    "/next-action",
    response_model=AdaptiveDecision
)
def get_next_interview_action(
    request: AdaptiveDecisionRequest
):
    try:
        return decide_next_action(request)

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc)
        ) from exc


@router.post(
    "/follow-up",
    response_model=GeneratedQuestion
)
def create_interview_follow_up(
    request: FollowUpGenerationRequest
):
    if not request.candidate_answer.strip():
        raise HTTPException(
            status_code=422,
            detail="Answer cannot be empty",
        )

    try:
        return generate_follow_up_question(request)

    except ValueError as exc:
        message = str(exc)

        if message == (
            "Evaluation total does not match individual scores"
        ):
            raise HTTPException(
                status_code=422,
                detail=message,
            ) from exc

        if message == (
            "Adaptive decision is advance; "
            "no follow-up should be generated"
        ):
            raise HTTPException(
                status_code=409,
                detail=message,
            ) from exc

        logger.exception("Follow-up generation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to generate follow-up question",
        ) from exc

    except Exception as exc:
        logger.exception("Follow-up generation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to generate follow-up question",
        ) from exc