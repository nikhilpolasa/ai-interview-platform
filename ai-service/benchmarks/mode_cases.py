"""Synthetic review references only. No provider/settings import or application state."""
import json
from pathlib import Path
from app.schemas.practice import NAMES
from app.schemas.dialogue import DialogueRequest, ConversationEvaluationRequest
from app.schemas.artifact import ArtifactRequest

DATA = Path(__file__).with_name('mode-seeds-v1.json')

def load_cases():
    return json.loads(DATA.read_text(encoding='utf-8'))

def question_for(case):
    return dict(question=case['question'], topic=case['topic'], section_name=NAMES[case['round']], difficulty=case['difficulty'])

def scope_for(case):
    category=case['round']
    mode={'TECHNICAL':'TECHNICAL_ONLY','BEHAVIORAL':'BEHAVIORAL_ONLY','CODING':'CODING_ONLY','SQL':'SQL_ONLY'}.get(category,'CUSTOM')
    return dict(version='practice-modes-v1', mode=mode, category=category, allowed_categories=[category], topics=[case['topic']], difficulty=case['difficulty'])

def evaluation_for(case):
    model=ArtifactRequest if case['round'] in ['CODING','SYSTEM_DESIGN'] else ConversationEvaluationRequest
    return model(question=question_for(case), answer=case['answer'], round=case['round'], rubric_version=case['rubric_version'], prompt_version=case['prompt_version'], practice_scope=scope_for(case))

def dialogue_for(case, intent='PRIMARY', evaluation=None):
    sources=[dict(ref='synthetic/projects/0/name',kind='CANDIDATE_CLAIM',text='Atlas',origin='USER_PROVIDED')] if case['round']=='PROJECT' else []
    focus=None
    if evaluation:
        annotation=next(e for e in evaluation.evidence if e.kind=='improvement' and e.index==0)
        focus=dict(dimension=annotation.dimension,quote=annotation.quote,improvement=evaluation.improvements[0])
    return DialogueRequest(contract_version='dialogue-language-v1',intent=intent,round=case['round'],role='Software Engineer',experience_level='junior',section=dict(name=NAMES[case['round']],objective='Use this synthetic reference scenario within the selected topic: '+case['question'],topics=[case['topic']],difficulty=case['difficulty']),remaining_seconds=600,context=dict(memory=[],sources=sources,memory_characters=0,omitted_answers=0),project_names=['Atlas'] if sources else [],current_question=question_for(case) if intent!='PRIMARY' else None,focus=focus,clarification_request=None,previous_questions=[case['question']] if intent!='PRIMARY' else [],coverage=[dict(section=NAMES[case['round']],asked=int(intent!='PRIMARY'))],practice_scope=scope_for(case))
