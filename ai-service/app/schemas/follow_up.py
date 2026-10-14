
from pydantic import BaseModel, Field

from app.schemas.question import GeneratedQuestion
from app.schemas.evaluation import AnswerEvaluationResult


class FollowUpGenerationRequest(BaseModel):
    original_question: GeneratedQuestion

    candidate_answer: str = Field(
        min_length=1,
        max_length=5000,
    )

    evaluation: AnswerEvaluationResult

    followups_used: int = Field(
        default=0,
        ge=0,
    )

    max_followups: int = Field(
        default=1,
        ge=0,
        le=2,
    )

    previous_questions: list[str] = Field(
        default_factory=list,
        max_length=20,
    )
