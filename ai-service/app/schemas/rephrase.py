from pydantic import BaseModel, Field
from app.schemas.question import GeneratedQuestion


class RephraseRequest(BaseModel):
    question: GeneratedQuestion
    previous_rephrasings: list[str] = Field(default_factory=list, max_length=2)
