from typing import Literal
from pydantic import BaseModel,ConfigDict,Field,model_validator
from app.schemas.practice import PracticeScope
from app.schemas.evaluation import AnswerEvaluationRequest,GroundedEvaluationResult,EvaluationScores,EvidenceAnnotation

class ArtifactRequest(AnswerEvaluationRequest):
    model_config=ConfigDict(extra='forbid')
    round:Literal['CODING','SYSTEM_DESIGN']
    rubric_version:Literal['artifact-anchors-v1']
    prompt_version:Literal['artifact-evaluation-v1']
    practice_scope: PracticeScope|None = None

    @model_validator(mode='after')
    def enforce_practice(self):
        if self.practice_scope: self.practice_scope.check_question(self.question,self.round)
        return self

class ArtifactAssessment(BaseModel):
    model_config=ConfigDict(extra='forbid')
    round:Literal['CODING','SYSTEM_DESIGN']
    rubric_version:Literal['artifact-anchors-v1']
    prompt_version:Literal['artifact-evaluation-v1']
    uncertainty:Literal['LOW','MEDIUM','HIGH']
    uncertainty_code:Literal['SUFFICIENT_DETAIL','LIMITED_DETAIL','AMBIGUOUS_SCOPE','CLAIM_NOT_VERIFIED']
    execution_status:Literal['UNAVAILABLE','NOT_APPLICABLE']

class ArtifactEvaluation(GroundedEvaluationResult):
    model_config=ConfigDict(extra='forbid')
    assessment:ArtifactAssessment

class ArtifactDraft(BaseModel):
    model_config=ConfigDict(extra='forbid')
    scores:EvaluationScores
    strengths:list[str]=Field(max_length=8)
    improvements:list[str]=Field(max_length=8)
    feedback:str=Field(min_length=10,max_length=2000)
    evidence:list[EvidenceAnnotation]=Field(max_length=17)
    assessment:ArtifactAssessment
