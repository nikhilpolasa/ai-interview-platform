import re
import unicodedata
from app.schemas.dialogue import DialogueRequest,DialogueResponse

def validate_dialogue(result:DialogueResponse,request:DialogueRequest)->DialogueResponse:
    q=result.question
    if request.interaction_policy:
        if q.question.count('?')!=1: raise ValueError('One clear question required')
        normalize=lambda s:set(re.sub(r'\b\d+\b',' ',re.sub(r'[^\w\s]',' ',re.sub(r'(?<=\w)[-‐‑–](?=\w)','',unicodedata.normalize('NFKC',s).lower()))).split())
        a=normalize(q.question)
        for previous in request.previous_questions:
            b=normalize(previous);intersection=len(a&b)
            if a==b or min(len(a),len(b))>=8 and intersection/len(a|b)>=0.9: raise ValueError('Near duplicate question')
    if request.practice_scope: request.practice_scope.check_question(q,request.round)
    if result.intent!=request.intent or q.section_name!=request.section.name or q.difficulty!=request.section.difficulty or not 10<=len(q.question.strip())<=500 or not q.question.strip().endswith('?'):
        raise ValueError('Invalid dialogue question')
    if re.search(r'```|\b(the answer is|the solution is|you should be hired|i observed your)\b',q.question,re.I):
        raise ValueError('Question contains unsupported observation or solution')
    if len(set(result.source_refs))!=len(result.source_refs) or any(ref not in {s.ref for s in request.context.sources} for ref in result.source_refs):
        raise ValueError('Unsupported source reference')
    if request.current_question and q.topic!=request.current_question.topic:
        raise ValueError('Probe changed topic')
    if request.focus:
        if result.focus_dimension!=request.focus.dimension or result.focus_quote!=request.focus.quote:
            raise ValueError('Probe changed evidence focus')
    elif result.focus_dimension is not None or result.focus_quote is not None:
        raise ValueError('Invented probe focus')
    normalized=lambda text:' '.join(text.lower().split())
    if normalized(q.question) in {normalized(text) for text in request.previous_questions}:
        raise ValueError('Repeated question')
    if request.intent=='PRIMARY' and request.context.sources and not result.source_refs:
        raise ValueError('Missing source reference')
    if request.intent=='PRIMARY' and request.round=='PROJECT' and request.project_names and not any(name.lower() in q.question.lower() for name in request.project_names):
        raise ValueError('Project question lost its reviewed source')
    return result

