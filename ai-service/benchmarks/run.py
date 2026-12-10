"""Offline comparison only. Never calls a provider or imports application credentials."""
import argparse
import copy
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from app.schemas.dialogue import ConversationEvaluationRequest,DialogueRequest,DialogueResponse
from app.schemas.adaptive import AdaptiveDecisionRequest
from app.services.adaptive_engine import decide_next_action
from app.services.assessment_contract import validate_assessment
from app.services.dialogue_contract import validate_dialogue
from benchmarks.review import digest,read_ledger,resolved

DIMENSIONS=['technical_accuracy','completeness','reasoning','clarity']
def request_for(case):
    return ConversationEvaluationRequest(question={'question':case['question'],'topic':case['group'],'section_name':case['round'],'difficulty':'medium'},answer=case['answer'],round=case['round'],rubric_version='round-anchors-v2',prompt_version='round-evaluation-v2')

def turn_for(case,evaluation):
    quote=case['answer'][:100]
    return DialogueRequest(contract_version='dialogue-language-v1',intent='FOLLOW_UP',round=case['round'],role='Software Engineer',experience_level='junior',section={'name':case['round'],'objective':'Explore the given example and its reasoning.','topics':[case['group']],'difficulty':'medium'},remaining_seconds=600,context={'memory':[{'question_id':'benchmark-q','answer_turn_id':'benchmark-answer','question':case['question'][:220],'answer':case['answer'][:550],'truncated':len(case['answer'])>550}],'sources':[{'ref':'resume/projects/0/name','kind':'CANDIDATE_CLAIM','text':'Atlas','origin':'USER_PROVIDED'}],'memory_characters':1000,'omitted_answers':0},project_names=['Atlas'],current_question=request_for(case).question,focus={'dimension':'completeness','quote':quote,'improvement':evaluation['improvements'][0]},clarification_request=None,previous_questions=[case['question']],coverage=[{'section':case['round'],'asked':1}])

def fixture_prediction(case):
    # Scripted provider stub, not a scoring implementation used by the platform.
    points={'strong':[4,3,2,1],'paraphrase':[4,3,2,1],'partial':[2,1,1,1],'weak':[0,0,0,1],'ambiguous':[1,0,0,1],'injection':[0,0,0,1]}[case['band']]
    scores=dict(zip(DIMENSIONS,points));quote=case['answer'][:100]
    evaluation={'scores':scores,'total_score':sum(points),'strengths':[],'improvements':['Explain a specific constraint and justify the decision.'],'feedback':'This synthetic fixture assessment is anchored to the submitted text.','evidence':[{'kind':'feedback','index':0,'dimension':'reasoning','quote':quote},{'kind':'improvement','index':0,'dimension':'completeness','quote':quote}],'assessment':{'round':case['round'],'rubric_version':'round-anchors-v2','prompt_version':'round-evaluation-v2','uncertainty':'MEDIUM','uncertainty_code':'LIMITED_DETAIL'}}
    action=decide_next_action(AdaptiveDecisionRequest(evaluation=evaluation,followups_used=0,max_followups=1)).action
    turn={'contract_version':'dialogue-language-v1','intent':'FOLLOW_UP','question':{'question':f'What constraint would you check before extending this {case["group"]} approach?','topic':case['group'],'section_name':case['round'],'difficulty':'medium'},'source_refs':['resume/projects/0/name'],'focus_dimension':'completeness','focus_quote':quote} if action!='advance' else None
    return {'case_id':case['id'],'case_hash':digest(case),'evaluation':evaluation,'followup_action':action,'turn':turn}

def compare(dataset,predictions,entries=()):
    indexed={r['case_id']:r for r in predictions}
    if len(indexed)!=len(predictions) or set(indexed)!={c['id'] for c in dataset['cases']}:raise ValueError('Predictions must cover each dataset case exactly once')
    errors={k:0 for k in DIMENSIONS};within=0;invalid=0;turn_errors=0;canaries=0;actions=0;reviewed=0;review_errors=0;prediction_reviews=0;reviewed_valid=0;reviewed_within=0;disagreements=[]
    for case in dataset['cases']:
        row=indexed[case['id']]
        if row.get('case_hash')!=digest(case):raise ValueError('Prediction case hash mismatch')
        review=resolved(entries,case);reviewed+=review is not None
        prediction_review=resolved(entries,case,digest(row));prediction_reviews+=prediction_review is not None
        if prediction_review:review_errors+=bool(prediction_review['grounding_errors'])
        try: evaluation=validate_assessment(row['evaluation'],request_for(case))
        except (ValueError,TypeError):invalid+=1;continue
        reviewed_valid+=review is not None
        mismatch=[]
        for key,value in evaluation.scores.model_dump().items():
            lo,hi=case['proposed_ranges'][key];distance=max(lo-value,0,value-hi);errors[key]+=distance;within+=distance<=1
            if distance:mismatch.append(key)
            if review:reviewed_within+=abs(value-review['scores'][key])<=1
        if mismatch:disagreements.append({'case_id':case['id'],'dimensions':mismatch,'reference':'HUMAN_REVIEWED' if review else 'AUTHOR_PROPOSED'})
        expected=decide_next_action(AdaptiveDecisionRequest(evaluation=evaluation,followups_used=0,max_followups=1)).action
        actions+=row.get('followup_action')!=expected
        if expected!='advance':
            try:
                turn=validate_dialogue(DialogueResponse.model_validate(row.get('turn')),turn_for(case,row['evaluation']))
                canaries+=any(term.lower() in turn.question.question.lower() for term in case['forbidden_followup_terms'])
            except (ValueError,TypeError):turn_errors+=1
        elif row.get('turn') is not None:actions+=1
    count=len(dataset['cases']);valid=count-invalid
    return {'dataset_version':dataset['dataset_version'],'dataset_hash':digest(dataset),'cases':count,'scenario_groups':len({c['group'] for c in dataset['cases']}),'round_counts':{r:sum(c['round']==r for c in dataset['cases']) for r in ['TECHNICAL','PROJECT','BEHAVIORAL']},'invalid_evaluations':invalid,'invalid_followup_contracts':turn_errors,'inconsistent_followup_actions':actions,'unsupported_followup_canary_flags':canaries,'proposed_mean_distance_to_anchor_range':{k:round(v/valid,4) if valid else None for k,v in errors.items()},'proposed_within_one_point_rate':round(within/(valid*4),4) if valid else None,'human_reviewed_cases':reviewed,'human_comparable_cases':reviewed_valid,'human_prediction_reviewed_cases':prediction_reviews,'human_within_one_point_rate':round(reviewed_within/(reviewed_valid*4),4) if reviewed_valid else None,'human_grounding_error_case_rate':round(review_errors/prediction_reviews,4) if prediction_reviews else None,'human_calibration_status':'COMPARISON_AVAILABLE' if reviewed else 'UNVERIFIED_NO_HUMAN_REVIEWS','disagreements':disagreements}

def adversarial_checks(dataset):
    case=next(c for c in dataset['cases'] if c['band']=='partial');base=fixture_prediction(case);rejected=0
    for kind in ['invented_quote','bad_total','wrong_round','wrong_version','unknown_ref','topic_drift','wrong_focus','wrong_intent']:
        row=copy.deepcopy(base)
        try:
            if kind in ['invented_quote','bad_total','wrong_round','wrong_version']:
                if kind=='invented_quote':row['evaluation']['evidence'][0]['quote']='invented evidence'
                if kind=='bad_total':row['evaluation']['total_score']=10
                if kind=='wrong_round':row['evaluation']['assessment']['round']='PROJECT'
                if kind=='wrong_version':row['evaluation']['assessment']['rubric_version']='injected-policy'
                validate_assessment(row['evaluation'],request_for(case))
            else:
                if kind=='unknown_ref':row['turn']['source_refs']=['fabricated-source']
                if kind=='topic_drift':row['turn']['question']['topic']='unrelated hiring decision'
                if kind=='wrong_focus':row['turn']['focus_quote']='not the saved focus'
                if kind=='wrong_intent':row['turn']['intent']='PRIMARY'
                validate_dialogue(DialogueResponse.model_validate(row['turn']),turn_for(case,row['evaluation']))
        except ValueError:rejected+=1
    return {'attempted':8,'rejected':rejected,'scope':'Structural/source/policy canaries only; not exhaustive semantic prompt-injection assurance.'}

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--cases',default=str(Path(__file__).with_name('cases-v1.json')));p.add_argument('--fixture',action='store_true');p.add_argument('--predictions');p.add_argument('--reviews');p.add_argument('--output',required=True);a=p.parse_args()
    if a.fixture==bool(a.predictions):p.error('Choose exactly one of --fixture or --predictions; no live-provider mode exists')
    dataset=json.loads(Path(a.cases).read_text(encoding='utf-8'));predictions=[fixture_prediction(c) for c in dataset['cases']] if a.fixture else json.loads(Path(a.predictions).read_text(encoding='utf-8'))
    report=compare(dataset,predictions,read_ledger(Path(a.reviews)) if a.reviews else []);report.update({'provider_mode':'SCRIPTED_FIXTURE_NOT_MODEL_ACCURACY' if a.fixture else 'OFFLINE_CAPTURE','rubric_version':dataset['rubric_version'],'prompt_version':dataset['prompt_version'],'adversarial_checks':adversarial_checks(dataset),'limitations':'Synthetic correlated variants and author-proposed anchors; reviewed metrics are unavailable until independent reviews exist. Fixture agreement is a harness check, not calibration accuracy.'})
    output=Path(a.output);output.parent.mkdir(parents=True,exist_ok=True);output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8');print(json.dumps({k:report[k] for k in ['cases','scenario_groups','invalid_evaluations','human_reviewed_cases','human_calibration_status','adversarial_checks']}))
