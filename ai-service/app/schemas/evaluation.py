
from pydantic import BaseModel, Field
from typing import Literal

from app.schemas.question import GeneratedQuestion


class AnswerEvaluationRequest(BaseModel):
    question: GeneratedQuestion
    answer: str = Field(min_length=1, max_length=5000)


class EvaluationScores(BaseModel):
    technical_accuracy: int = Field(ge=0, le=4)
    completeness: int = Field(ge=0, le=3)
    reasoning: int = Field(ge=0, le=2)
    clarity: int = Field(ge=0, le=1)


class AnswerEvaluationResult(BaseModel):
    scores: EvaluationScores
    total_score: int = Field(ge=0, le=10)

    strengths: list[str]
    improvements: list[str]
    feedback: str = Field(min_length=10)


class EvidenceAnnotation(BaseModel):
    kind: Literal['feedback','strength','improvement']
    index: int = Field(ge=0, le=29)
    dimension: Literal['technical_accuracy','completeness','reasoning','clarity']
    quote: str = Field(min_length=1, max_length=1000)


class GroundedEvaluationResult(AnswerEvaluationResult):
    evidence: list[EvidenceAnnotation] = Field(max_length=61)
