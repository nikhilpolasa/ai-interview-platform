from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from app.schemas.question import GeneratedQuestion
from app.schemas.evaluation import AnswerEvaluationRequest, GroundedEvaluationResult
from app.schemas.practice import PracticeScope, NAMES

Round = Literal['TECHNICAL','PROJECT','BEHAVIORAL','SQL']
DialogueRound=Literal['TECHNICAL','PROJECT','BEHAVIORAL','CODING','SYSTEM_DESIGN','SQL']
Intent = Literal['PRIMARY','FOLLOW_UP','CLARIFY_ANSWER','REPHRASE','EXPLAIN_QUESTION']
Dimension = Literal['technical_accuracy','completeness','reasoning','clarity']

class Strict(BaseModel):
    model_config=ConfigDict(extra='forbid')

class MemoryTurn(Strict):
    question_id: str=Field(max_length=128)
    answer_turn_id: str=Field(max_length=128)
    question: str=Field(max_length=220)
    answer: str=Field(max_length=550)
    truncated: bool

class DialogueSource(Strict):
    ref: str=Field(max_length=300)
    kind: Literal['CANDIDATE_CLAIM','JD_REQUIREMENT']
    text: str=Field(max_length=300)
    origin: Literal['EXTRACTED','USER_PROVIDED','INFERRED']

class DialogueContext(Strict):
    memory: list[MemoryTurn]=Field(max_length=6)
    sources: list[DialogueSource]=Field(max_length=48)
    memory_characters: int=Field(ge=0,le=6000)
    omitted_answers: int=Field(ge=0)

class Section(Strict):
    name: str=Field(max_length=120)
    objective: str=Field(max_length=2000)
    topics: list[str]=Field(max_length=8)
    difficulty: Literal['easy','medium','hard']

class Focus(Strict):
    dimension: Dimension
    quote: str=Field(min_length=1,max_length=1000)
    improvement: str=Field(min_length=1,max_length=1000)

class Coverage(Strict):
    section: str=Field(max_length=120)
    asked: int=Field(ge=0,le=90)

class InteractionPolicy(Strict):
    version: Literal['adaptive-text-v2']
    coaching_allowed: bool
    single_question: Literal[True]

class DialogueRequest(Strict):
    interaction_policy: InteractionPolicy|None = None
    practice_scope: PracticeScope|None = None
    contract_version: Literal['dialogue-language-v1']
    intent: Intent
    round: DialogueRound
    role: str=Field(min_length=3,max_length=120)
    experience_level: Literal['student','intern','junior','mid','senior']
    section: Section
    remaining_seconds: int=Field(ge=0,le=5400)
    context: DialogueContext
    project_names: list[str]=Field(max_length=3)
    current_question: GeneratedQuestion|None
    focus: Focus|None
    clarification_request: str|None=Field(max_length=250)
    previous_questions: list[str]=Field(max_length=20)
    coverage: list[Coverage]=Field(max_length=20)

    @model_validator(mode='after')
    def enforce_practice(self):
        s=self.practice_scope
        if s:
            if self.round!=s.category or self.section.name!=NAMES[s.category] or self.section.difficulty!=s.difficulty or self.section.topics!=s.topics:
                raise ValueError('Dialogue scope mismatch')
            if self.current_question: s.check_question(self.current_question,self.round)
        assessment = s and (s.goal == 'MOCK_INTERVIEW' or (s.goal is None and s.mode == 'FULL_MOCK'))
        if self.interaction_policy and (not s or assessment and self.interaction_policy.coaching_allowed):
            raise ValueError('Invalid interaction policy')
        return self

class DialogueQuestion(GeneratedQuestion):
    model_config=ConfigDict(extra='forbid')

class DialogueResponse(Strict):
    contract_version: Literal['dialogue-language-v1']
    intent: Intent
    question: DialogueQuestion
    source_refs: list[str]=Field(max_length=6)
    focus_dimension: Dimension|None
    focus_quote: str|None=Field(max_length=1000)

class Assessment(Strict):
    rubric_version: Literal['round-anchors-v2']
    prompt_version: Literal['round-evaluation-v2']
    round: Round
    uncertainty: Literal['LOW','MEDIUM','HIGH']
    uncertainty_code: Literal['SUFFICIENT_DETAIL','LIMITED_DETAIL','AMBIGUOUS_SCOPE','CLAIM_NOT_VERIFIED']

class ConversationEvaluationRequest(AnswerEvaluationRequest):
    model_config=ConfigDict(extra='forbid')
    round: Round
    rubric_version: Literal['round-anchors-v2']
    prompt_version: Literal['round-evaluation-v2']
    practice_scope: PracticeScope|None = None

    @model_validator(mode='after')
    def enforce_practice(self):
        if self.practice_scope: self.practice_scope.check_question(self.question,self.round)
        return self

class ConversationEvaluation(GroundedEvaluationResult):
    model_config=ConfigDict(extra='forbid')
    assessment: Assessment
