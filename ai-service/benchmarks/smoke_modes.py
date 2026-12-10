"""Explicit, single-case opt-in only. Default previews usage without loading credentials."""
import argparse
import contextlib
import io
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from benchmarks.mode_cases import load_cases, evaluation_for, dialogue_for

def plan(case):
    if case['round'] not in ['TECHNICAL','BEHAVIORAL','PROJECT','SQL']:
        raise ValueError('This small smoke test supports conversational cases only; artifact execution remains unavailable')
    return dict(case_id=case['id'],model='gemini-3.5-flash-lite',maximum_provider_calls=3,maximum_attempts_per_call=1,timeout_ms_per_call=30000,operations=['generate independent primary','evaluate fixed seed question/sample answer','generate evidence-focused probe only if adaptive policy requests it'],provider_verified=False)

def execute(case, output):
    # Called exclusively after explicit --allow-paid. Never imported by automated fixture checks.
    from google import genai
    from google.genai import types
    from app.core.config import settings
    from app.services import dialogue_language, answer_evaluator
    from app.schemas.adaptive import AdaptiveDecisionRequest
    from app.services.adaptive_engine import decide_next_action
    client=genai.Client(api_key=settings.gemini_api_key,http_options=types.HttpOptions(timeout=30000,retry_options=types.HttpRetryOptions(attempts=1)))
    dialogue_language.client=client
    answer_evaluator.client=client
    calls=0
    try:
        calls+=1
        primary=dialogue_language.generate_dialogue(dialogue_for(case))
        calls+=1
        request=evaluation_for(case)
        with contextlib.redirect_stdout(io.StringIO()):
            evaluation=answer_evaluator.evaluate_answer(request,grounded=True,calibration=request)
        decision=decide_next_action(AdaptiveDecisionRequest(evaluation=evaluation,followups_used=0,max_followups=1))
        probe=None
        if decision.action!='advance':
            calls+=1
            probe=dialogue_language.generate_dialogue(dialogue_for(case,'CLARIFY_ANSWER' if decision.action=='clarify' else 'FOLLOW_UP',evaluation))
        report={**plan(case),'provider_verified':True,'application_journey_verified':False,'attempted_provider_calls':calls,'human_semantic_review':'PENDING','synthetic_inputs_only':True,'primary':primary.model_dump(),'fixed_seed_question':request.question.model_dump(),'sample_answer':case['answer'],'evaluation':evaluation.model_dump(),'decision':decision.model_dump(),'probe':probe.model_dump() if probe else None,'limitations':'Independent primary generation and fixed seed evaluation, not a browser journey, hiring calibration or isolation test. Usage/cost must be confirmed in the provider account.'}
        output.parent.mkdir(parents=True,exist_ok=True)
        with output.open('x',encoding='utf-8') as stream: json.dump(report,stream,indent=2);stream.write('\n')
        return {'case_id':case['id'],'attempted_provider_calls':calls,'validated':True,'human_semantic_review':'PENDING'}
    finally:
        client.close()

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--case',default='sql-joins-partial')
    flags=parser.add_mutually_exclusive_group();flags.add_argument('--allow-paid',action='store_true');flags.add_argument('--dry-run',action='store_true')
    parser.add_argument('--output',help='New controlled local JSON artifact; required for opt-in. Never use real candidate data.')
    args=parser.parse_args(argv)
    try:
        case=next(c for c in load_cases()['cases'] if c['id']==args.case)
        preview=plan(case)
        if not args.allow_paid:
            print(json.dumps({**preview,'mode':'DRY_RUN_NO_CREDENTIAL_READ_NO_PROVIDER_CALLS'}));return 0
        if not args.output: parser.error('--output is required with --allow-paid')
        output=Path(args.output)
        if output.exists(): parser.error('Output already exists; no provider call was made')
        print(json.dumps(execute(case,output)));return 0
    except Exception:
        # Never print SDK exceptions, keys, response bodies or settings validation details.
        print('SMOKE_UNAVAILABLE: configuration, provider, contract or artifact failure; no retry performed.',file=sys.stderr);return 1

if __name__=='__main__':
    raise SystemExit(main())
