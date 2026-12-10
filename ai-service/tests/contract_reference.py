"""Executable reference contracts for shared fixtures and captured Express requests.

Imports schemas only: no configuration, .env, SDK clients or provider calls.
"""
import json
import sys
from pathlib import Path

# Support the documented direct CLI invocation as well as unittest discovery.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.schemas.resume import ResumeAnalyzeRequest, ResumeProfile
from app.schemas.interview import InterviewPlanRequest, InterviewBlueprint
from app.schemas.question import QuestionGenerationRequest, GeneratedQuestion
from app.schemas.evaluation import AnswerEvaluationRequest, AnswerEvaluationResult
from app.schemas.adaptive import AdaptiveDecisionRequest, AdaptiveDecision
from app.schemas.follow_up import FollowUpGenerationRequest
from app.schemas.rephrase import RephraseRequest
from app.schemas.grounding import JDRequest
from app.schemas.dialogue import DialogueRequest,ConversationEvaluationRequest
from app.schemas.artifact import ArtifactRequest

FIXTURE = Path(__file__).resolve().parents[2] / "backend/tests/fixtures/workflow.json"
REQUEST_MODELS = {
    "/interview/evaluate-artifact": ArtifactRequest,
    "/interview/dialogue-turn": DialogueRequest,
    "/interview/evaluate-conversation": ConversationEvaluationRequest,
    "/interview/jd": JDRequest,
    "/interview/evaluate-grounded": AnswerEvaluationRequest,
    "/interview/rephrase": RephraseRequest,
    "/resume/analyze": ResumeAnalyzeRequest,
    "/interview/plan": InterviewPlanRequest,
    "/interview/question": QuestionGenerationRequest,
    "/interview/evaluate": AnswerEvaluationRequest,
    "/interview/next-action": AdaptiveDecisionRequest,
    "/interview/follow-up": FollowUpGenerationRequest,
}


def validate_fixtures():
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    for key, model in [("profile", ResumeProfile), ("blueprint", InterviewBlueprint),
                       ("question", GeneratedQuestion), ("evaluation", AnswerEvaluationResult),
                       ("decision", AdaptiveDecision)]:
        model.model_validate(fixture[key])
    return fixture


if __name__ == "__main__":
    validate_fixtures()
    captures = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    seen = set()
    for capture in captures:
        REQUEST_MODELS[capture["path"]].model_validate(capture["body"])
        seen.add(capture["path"])
    required={"/resume/analyze","/interview/plan","/interview/jd","/interview/dialogue-turn","/interview/evaluate-conversation"} if '--professional-web' in sys.argv else set(REQUEST_MODELS)
    if '--adaptive-v2' in sys.argv:
        required={'/interview/dialogue-turn','/interview/evaluate-conversation','/interview/evaluate-artifact'}
    if '--practice-modes' in sys.argv:
        required={'/interview/dialogue-turn','/interview/evaluate-conversation','/interview/evaluate-artifact','/interview/next-action'}
    if '--practice-web' in sys.argv:
        required={'/resume/analyze','/interview/jd','/interview/dialogue-turn','/interview/evaluate-conversation','/interview/evaluate-artifact','/interview/next-action'}
    if '--workflow-web' in sys.argv:
        required={'/interview/dialogue-turn','/interview/evaluate-conversation','/interview/next-action'}
    if '--sql-web' in sys.argv:
        required={'/interview/dialogue-turn','/interview/evaluate-conversation'}
    if '--coding-web' in sys.argv:
        required={'/interview/dialogue-turn','/interview/evaluate-artifact'}
    if not required.issubset(seen):
        raise AssertionError("Not all Express AI request contracts were exercised")
    print(f"Validated shared responses and {len(captures)} captured requests against real Pydantic models.")
