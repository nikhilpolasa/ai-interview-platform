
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

def safe_ai_failure(exc):
    status = getattr(exc, 'status_code', getattr(exc, 'code', None))
    if isinstance(status, int) and 400 <= status <= 599:
        return f'PROVIDER_HTTP_{status}'
    if isinstance(exc, (TypeError, AttributeError)):
        return 'SDK_CONTRACT_ERROR'
    if type(exc).__name__ == 'ValidationError':
        return 'MODEL_CONTRACT_INVALID'
    fixed = {'Invalid answer evidence':'MODEL_EVIDENCE_INVALID',
             'Unsupported assessment evidence':'MODEL_EVIDENCE_INVALID',
             'Assessment policy changed':'MODEL_POLICY_INVALID',
             'Inconsistent assessment policy or total':'MODEL_POLICY_INVALID'}
    if isinstance(exc, ValueError) and str(exc) in fixed:
        return fixed[str(exc)]
    kind = type(exc).__name__
    return ('ERROR_' + kind.upper()) if kind.isidentifier() and len(kind) <= 60 else 'GENERATION_FAILED'

from app.schemas.rephrase import RephraseRequest
from app.services.rephrase_generator import rephrase_question
from app.schemas.grounding import JDRequest, JDProfile
from app.services.jd_analyzer import analyze_jd
from app.schemas.evaluation import GroundedEvaluationResult
from app.schemas.dialogue import DialogueRequest,DialogueResponse,ConversationEvaluationRequest,ConversationEvaluation
from app.services.dialogue_language import generate_dialogue

from app.schemas.artifact import ArtifactRequest,ArtifactEvaluation
from app.services.artifact_evaluator import evaluate_artifact

@router.post('/evaluate-artifact',response_model=ArtifactEvaluation)
def artifact_review(request:ArtifactRequest):
    try:return evaluate_artifact(request)
    except Exception as exc:
        logger.warning('Artifact evaluation failed')
        raise HTTPException(status_code=502,detail='Unable to review saved artifact') from exc

@router.post('/dialogue-turn',response_model=DialogueResponse)
def dialogue_turn(request:DialogueRequest):
    try:
        return generate_dialogue(request)
    except Exception as exc:
        # Private-service diagnostics only; never return provider bodies, prompts,
        # keys, or raw exception messages to the browser/operator logs.
        failure = safe_ai_failure(exc)
        raise HTTPException(status_code=502,detail='Unable to compose interview turn',headers={'X-AI-Failure-Code':failure})

@router.post('/evaluate-conversation',response_model=ConversationEvaluation)
def evaluate_conversation(request:ConversationEvaluationRequest):
    try:
        return evaluate_answer(request,grounded=True,calibration=request)
    except Exception as exc:
        raise HTTPException(status_code=502,detail='Unable to assess interview evidence',headers={'X-AI-Failure-Code':safe_ai_failure(exc)})


@router.post('/evaluate-grounded', response_model=GroundedEvaluationResult)
def evaluate_grounded_interview_answer(request: AnswerEvaluationRequest):
    try:
        return evaluate_answer(request, grounded=True)
    except Exception:
        raise HTTPException(status_code=502, detail='Unable to evaluate answer evidence')


@router.post('/jd', response_model=JDProfile)
def analyze_job_description(request: JDRequest):
    try:
        return analyze_jd(request)
    except Exception:
        raise HTTPException(status_code=502, detail='Unable to analyze job description')


@router.post('/rephrase', response_model=GeneratedQuestion)
def rephrase_interview_question(request: RephraseRequest):
    try:
        return rephrase_question(request)
    except Exception:
        raise HTTPException(status_code=502, detail='Unable to rephrase question')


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
        logger.warning("Question generation failed")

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
        logger.warning("Answer evaluation failed")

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

        logger.warning("Follow-up generation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to generate follow-up question",
        ) from exc

    except Exception as exc:
        logger.warning("Follow-up generation failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to generate follow-up question",
        ) from exc
