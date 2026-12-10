"""Controller-owned scope; optional for compatibility with historical jobs."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

Category = Literal['TECHNICAL', 'BEHAVIORAL', 'PROJECT', 'CODING', 'SQL', 'SYSTEM_DESIGN']
TOPICS = {
    'TECHNICAL': ['fundamentals', 'APIs', 'databases', 'debugging'],
    'BEHAVIORAL': ['collaboration', 'conflict resolution', 'ownership', 'reflection'],
    'PROJECT': ['contribution', 'design choices', 'project debugging', 'learning'],
    'CODING': ['algorithms', 'edge cases', 'complexity'],
    'SQL': ['joins', 'aggregation', 'window functions', 'transactions', 'query optimization', 'indexing', 'normalization', 'alternatives'],
    'SYSTEM_DESIGN': ['requirements', 'scalability', 'consistency', 'fault tolerance', 'security'],
}
NAMES = dict(zip(TOPICS, ['Role Fundamentals', 'Behavioral and Collaboration', 'Project Deep Dive', 'Coding', 'SQL', 'System Design']))
PRESETS = {'FULL_MOCK': list(TOPICS), 'TECHNICAL_ONLY': ['TECHNICAL'], 'BEHAVIORAL_ONLY': ['BEHAVIORAL'], 'CODING_ONLY': ['CODING'], 'SQL_ONLY': ['SQL']}

class PracticeScope(BaseModel):
    model_config = ConfigDict(extra='forbid')
    version: Literal['practice-modes-v1']
    mode: Literal['FULL_MOCK', 'TECHNICAL_ONLY', 'BEHAVIORAL_ONLY', 'CODING_ONLY', 'SQL_ONLY', 'CUSTOM']
    goal: Literal['PRACTICE', 'MOCK_INTERVIEW'] | None = None
    category: Category
    allowed_categories: list[Category] = Field(min_length=1, max_length=6)
    topics: list[str] = Field(min_length=1, max_length=8)
    difficulty: Literal['easy', 'medium', 'hard']

    @model_validator(mode='after')
    def validate_scope(self):
        if len(set(self.allowed_categories)) != len(self.allowed_categories) or self.category not in self.allowed_categories:
            raise ValueError('Invalid selected categories')
        if self.mode != 'CUSTOM' and set(self.allowed_categories) != set(PRESETS[self.mode]):
            raise ValueError('Preset categories changed')
        if len(set(self.topics)) != len(self.topics) or any(t not in TOPICS[self.category] for t in self.topics):
            raise ValueError('Invalid selected topics')
        return self

    def check_question(self, question, round_name):
        if round_name != self.category or question.section_name != NAMES[self.category] or question.difficulty != self.difficulty or question.topic not in self.topics:
            raise ValueError('Question outside selected practice scope')
