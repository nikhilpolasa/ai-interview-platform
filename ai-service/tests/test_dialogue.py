import copy
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from test_contracts import app
from fastapi.testclient import TestClient
from app.schemas.dialogue import DialogueRequest,DialogueResponse
from app.services import dialogue_language,answer_evaluator
from app.services.dialogue_contract import validate_dialogue
from app.services.assessment_contract import validate_assessment
from benchmarks.run import request_for,turn_for,fixture_prediction,compare,adversarial_checks
from benchmarks.review import record,read_ledger,resolved,digest

DATA=Path(__file__).resolve().parents[1]/'benchmarks/cases-v1.json'

class TestDialogue(unittest.TestCase):
    def setUp(self):
        self.dataset=json.loads(DATA.read_text(encoding='utf-8'));self.case=next(c for c in self.dataset['cases'] if c['band']=='partial');self.prediction=fixture_prediction(self.case)

    def test_private_failure_metadata_never_exposes_provider_payloads(self):
        request=turn_for(self.case,self.prediction['evaluation'])
        class ProviderDenied(Exception):
            status_code=403
        for error,code in [(ProviderDenied('private-provider-body'), 'PROVIDER_HTTP_403'),
                           (TypeError('private-sdk-body'), 'SDK_CONTRACT_ERROR'),
                           (RuntimeError('private-runtime-body'), 'ERROR_RUNTIMEERROR')]:
            with patch('app.api.interview.generate_dialogue',side_effect=error), TestClient(app) as client:
                response=client.post('/interview/dialogue-turn',json=request.model_dump(mode='json'))
            self.assertEqual(response.status_code,502)
            self.assertEqual(response.headers['x-ai-failure-code'],code)
            self.assertNotIn('private-',response.text)

    def test_real_language_contract_and_sdk_prompt_keep_control_and_memory_separate(self):
        req=turn_for(self.case,self.prediction['evaluation']);response=self.prediction['turn']
        with patch.object(dialogue_language.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(response))) as model:
            result=dialogue_language.generate_dialogue(req)
            self.assertEqual(result.intent,'FOLLOW_UP');self.assertIn('untrusted DATA',model.call_args.kwargs['input']);self.assertFalse(model.call_args.kwargs['store']);self.assertEqual(model.call_args.kwargs['timeout'],30)
        for patch_value in [{'intent':'PRIMARY'},{'source_refs':['invented']},{'focus_quote':'invented'}]:
            with self.subTest(patch=patch_value),self.assertRaises(ValueError):validate_dialogue(DialogueResponse.model_validate({**response,**patch_value}),req)
        with TestClient(app,raise_server_exceptions=False) as client:
            self.assertEqual(client.post('/interview/dialogue-turn',json={}).status_code,422)
            with patch('app.api.interview.generate_dialogue',return_value=DialogueResponse.model_validate(response)):
                self.assertEqual(client.post('/interview/dialogue-turn',json=req.model_dump()).status_code,200)

    def test_round_anchors_and_assessment_versions_are_in_the_actual_provider_prompt(self):
        case=next(c for c in self.dataset['cases'] if c['round']=='BEHAVIORAL' and c['band']=='strong');prediction=fixture_prediction(case);draft={k:v for k,v in prediction['evaluation'].items() if k!='total_score'}
        with patch.object(answer_evaluator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(draft))) as model:
            result=answer_evaluator.evaluate_answer(request_for(case),grounded=True,calibration=request_for(case));prompt=model.call_args.kwargs['input'];self.assertIn('not verified historical truth',prompt);self.assertIn('round-anchors-v2',prompt);self.assertEqual(result.assessment.round,'BEHAVIORAL');self.assertEqual(result.total_score,10)

    def test_compact_serving_schema_keeps_strict_score_and_evidence_validation(self):
        case=next(c for c in self.dataset['cases'] if c['round']=='BEHAVIORAL' and c['band']=='strong')
        draft={k:v for k,v in fixture_prediction(case)['evaluation'].items() if k!='total_score'}
        with patch.object(answer_evaluator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(draft))) as model:
            result=answer_evaluator.evaluate_answer(request_for(case),grounded=True,calibration=request_for(case))
        schema=model.call_args.kwargs['response_format']['schema']
        self.assertNotIn('maximum',schema['$defs']['EvaluationScores']['properties']['technical_accuracy'])
        self.assertIn('required',schema);self.assertEqual(result.total_score,10)
        for mutation in ['score','quote']:
            invalid=copy.deepcopy(draft)
            if mutation=='score': invalid['scores']['technical_accuracy']=5
            else: invalid['evidence'][0]['quote']='fabricated answer evidence'
            with patch.object(answer_evaluator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(invalid))), self.assertRaises(ValueError):
                answer_evaluator.evaluate_answer(request_for(case),grounded=True,calibration=request_for(case))

    def test_behavioral_assessment_rejects_unrelated_index_feedback_with_real_quote(self):
        case = next(c for c in self.dataset['cases'] if c['round'] == 'BEHAVIORAL' and c['band'] == 'strong')
        evaluation = fixture_prediction(case)['evaluation']
        evaluation['feedback'] = 'Explain the write overhead of maintaining an index.'
        with self.assertRaisesRegex(ValueError, 'unrelated indexing'):
            validate_assessment(evaluation, request_for(case))

    def test_synthetic_comparison_runs_all_cases_and_reports_absent_human_calibration(self):
        predictions=[fixture_prediction(c) for c in self.dataset['cases']];report=compare(self.dataset,predictions)
        self.assertEqual(report['cases'],120);self.assertEqual(report['scenario_groups'],20);self.assertEqual(report['human_reviewed_cases'],0);self.assertIsNone(report['human_within_one_point_rate']);self.assertIsNone(report['human_grounding_error_case_rate']);self.assertEqual(report['invalid_evaluations'],0)
        self.assertEqual(adversarial_checks(self.dataset)['rejected'],8)

    def test_comparator_detects_valid_but_disagreeing_scores_and_bad_followup_policy(self):
        predictions=[fixture_prediction(c) for c in self.dataset['cases']];predictions[0]['evaluation']['scores']={k:0 for k in ['technical_accuracy','completeness','reasoning','clarity']};predictions[0]['evaluation']['total_score']=0
        report=compare(self.dataset,predictions);self.assertTrue(report['disagreements']);self.assertGreater(report['inconsistent_followup_actions'],0)
        predictions[1]['evaluation']['evidence'][0]['quote']='invented';self.assertEqual(compare(self.dataset,predictions)['invalid_evaluations'],1)

    def test_review_ledger_requires_independent_votes_and_adjudication_and_detects_tampering(self):
        # These simulated records are confined to an owned temp directory, never published as human reviews.
        with tempfile.TemporaryDirectory(prefix='quality-review-') as directory:
            self.assertEqual(Path(directory).resolve().parent,Path(tempfile.gettempdir()).resolve());path=Path(directory)/'reviews.jsonl';scores=self.prediction['evaluation']['scores'];reason='Synthetic reviewer rationale used only to test the workflow.'
            with self.assertRaises(ValueError):record(path,self.case,'synthetic-a',scores,reason,[])
            record(path,self.case,'synthetic-a',scores,reason,[],attest=True)
            self.assertIsNone(resolved(read_ledger(path),self.case))
            with self.assertRaises(ValueError):record(path,self.case,'synthetic-a',scores,reason,[],attest=True)
            other={**scores,'technical_accuracy':1};record(path,self.case,'synthetic-b',other,reason,['uncertain example'],attest=True);self.assertIsNone(resolved(read_ledger(path),self.case))
            record(path,self.case,'synthetic-c',scores,reason,[],adjudicate=True,attest=True);self.assertIsNotNone(resolved(read_ledger(path),self.case))
            changed={**self.case,'prompt_version':'future-version'};self.assertIsNone(resolved(read_ledger(path),changed))
            lines=path.read_text().splitlines();row=json.loads(lines[0]);row['scores']['clarity']=0;lines[0]=json.dumps(row);path.write_text('\n'.join(lines)+'\n')
            with self.assertRaises(ValueError):read_ledger(path)

    def test_prediction_reviews_are_bound_to_the_exact_captured_output(self):
        with tempfile.TemporaryDirectory(prefix='quality-review-') as directory:
            path=Path(directory)/'reviews.jsonl';reason='Synthetic model-output review for hash-binding verification.';scores=self.prediction['evaluation']['scores'];prediction_hash=digest(self.prediction)
            for reviewer in ['synthetic-one','synthetic-two']:record(path,self.case,reviewer,scores,reason,[],attest=True,prediction_hash=prediction_hash)
            entries=read_ledger(path);self.assertIsNone(resolved(entries,self.case));self.assertIsNotNone(resolved(entries,self.case,prediction_hash));self.assertIsNone(resolved(entries,self.case,'0'*64))
