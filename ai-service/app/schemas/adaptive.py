
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.evaluation import AnswerEvaluationResult


AdaptiveAction = Literal[
    "advance",
    "follow_up",
    "clarify"
]


class AdaptiveDecisionRequest(BaseModel):
    evaluation: AnswerEvaluationResult

    followups_used: int = Field(
        default=0,
        ge=0
    )

    max_followups: int = Field(
        default=1,
        ge=0,
        le=2
    )


class AdaptiveDecision(BaseModel):
    action: AdaptiveAction

    reason: str = Field(
        min_length=5
    )

    focus_area: str | None = None
