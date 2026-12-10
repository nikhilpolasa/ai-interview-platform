import re
from app.schemas.dialogue import ConversationEvaluation,ConversationEvaluationRequest

def validate_assessment(value,request:ConversationEvaluationRequest)->ConversationEvaluation:
    result=ConversationEvaluation.model_validate(value)
    if result.total_score!=sum(result.scores.model_dump().values()) or result.assessment.round!=request.round or result.assessment.rubric_version!=request.rubric_version or result.assessment.prompt_version!=request.prompt_version:
        raise ValueError('Inconsistent assessment policy or total')
    if (result.assessment.uncertainty == 'HIGH' and result.assessment.uncertainty_code in {'LIMITED_DETAIL', 'AMBIGUOUS_SCOPE'}
            and result.total_score >= 8):
        raise ValueError('High score unsupported by the stated evidence')
    expected={('feedback',0),*(('strength',i) for i in range(len(result.strengths))),*(('improvement',i) for i in range(len(result.improvements)))}
    if len(result.evidence)!=len(expected) or {(e.kind,e.index) for e in result.evidence}!=expected or any(not e.quote.strip() or e.quote not in request.answer for e in result.evidence):
        raise ValueError('Unsupported assessment evidence')
    if request.round=='SQL' and re.search(r'\b(?:(?:i|we) (?:have )?(?:ran|executed) (?:your |the )?(?:sql|query|code)|(?:the |your )?(?:sql query|query|sql) (?:was )?executed successfully)\b', ' '.join([result.feedback,*result.strengths,*result.improvements]), re.I):
        raise ValueError('Unsupported SQL execution claim')
    if request.round == 'BEHAVIORAL':
        context = f'{request.question.question} {request.answer}'.lower()
        claims = ' '.join([result.feedback, *result.strengths, *result.improvements])
        terms = re.findall(r'\b(index(?:ed)? lookup|maintaining an index|index maintenance|write overhead|query plans?)\b',
                           claims, re.I)
        if any(term.lower() not in context for term in terms):
            raise ValueError('Behavioral assessment contains unrelated indexing feedback')
    return result
