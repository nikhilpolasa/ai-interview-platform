from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class SourceClaim(BaseModel):
    ref: str = Field(max_length=300)
    path: str = Field(max_length=200)
    value: str = Field(max_length=1000)
    origin: Literal['EXTRACTED','USER_PROVIDED','INFERRED']
    confirmed: bool


class Requirement(BaseModel):
    ref: str = Field(max_length=300)
    kind: str = Field(max_length=50)
    text: str = Field(min_length=1, max_length=500)
    quote: str = Field(min_length=1, max_length=1000)


class GroundingContext(BaseModel):
    schema_version: Literal[1]
    candidate_claims: list[SourceClaim] = Field(max_length=80)
    requirements: list[Requirement] = Field(max_length=40)


class JDItem(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=500)
    quote: str = Field(min_length=1, max_length=1000)


class JDProfile(BaseModel):
    model_config = ConfigDict(extra='forbid')
    title: JDItem | None
    seniority: JDItem | None
    responsibilities: list[JDItem] = Field(max_length=30)
    required_skills: list[JDItem] = Field(max_length=30)
    preferred_skills: list[JDItem] = Field(max_length=30)
    technologies: list[JDItem] = Field(max_length=30)
    expectations: list[JDItem] = Field(max_length=30)


class JDRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    text: str = Field(min_length=50, max_length=20000)
