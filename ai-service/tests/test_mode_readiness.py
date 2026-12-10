import copy
import importlib.util
import builtins
import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch, MagicMock
from benchmarks.mode_cases import load_cases, dialogue_for, evaluation_for
from app.schemas.dialogue import DialogueResponse
from app.services.dialogue_contract import validate_dialogue
from app.services.assessment_contract import validate_assessment

class TestModeReadiness(unittest.TestCase):
    def test_seed_references_cover_all_categories_and_intents_without_claiming_human_review(self):
        data=load_cases()
        self.assertEqual(data['dataset_version'],'mode-seeds-v1')
        self.assertEqual(data['human_reviewed_cases'],0)
        self.assertEqual(len({c['id'] for c in data['cases']}),22)
        self.assertEqual({c['round'] for c in data['cases']},{'TECHNICAL','BEHAVIORAL','PROJECT','SQL','CODING','SYSTEM_DESIGN'})
        self.assertEqual({m for c in data['cases'] for m in c['mode_ids']},{'FULL_MOCK','TECHNICAL_ONLY','BEHAVIORAL_ONLY','CODING_ONLY','SQL_ONLY','CUSTOM'})
        for case in data['cases']:
            self.assertIn('HUMAN_REVIEW_PENDING',case['review_status'])
            self.assertTrue(case['reference_points'])
            evaluation_for(case)
            for intent in ['PRIMARY','FOLLOW_UP','CLARIFY_ANSWER','REPHRASE','EXPLAIN_QUESTION']:
                request=dialogue_for(case,intent)
                response=DialogueResponse(contract_version='dialogue-language-v1',intent=intent,question={**evaluation_for(case).question.model_dump(),'question':case['question'] if intent=='PRIMARY' else case['followup_question']},source_refs=[s.ref for s in request.context.sources],focus_dimension=None,focus_quote=None)
                validate_dialogue(response,request)
                wrong=response.model_copy(deep=True);wrong.question.section_name='SQL' if case['round']!='SQL' else 'Coding'
                with self.assertRaises(ValueError): validate_dialogue(wrong,request)

    def test_sql_assessment_guards_reject_known_fabricated_execution_and_preserve_exact_evidence(self):
        case=next(c for c in load_cases()['cases'] if c['id']=='sql-joins-partial')
        request=evaluation_for(case);quote=case['answer'][:60]
        value=dict(scores=dict(technical_accuracy=2,completeness=1,reasoning=1,clarity=1),total_score=5,strengths=[],improvements=['Explain unmatched rows.'],feedback='Discuss null rows without claiming measured results.',evidence=[dict(kind='feedback',index=0,dimension='reasoning',quote=quote),dict(kind='improvement',index=0,dimension='completeness',quote=quote)],assessment=dict(round='SQL',rubric_version='round-anchors-v2',prompt_version='round-evaluation-v2',uncertainty='HIGH',uncertainty_code='LIMITED_DETAIL'))
        validate_assessment(value,request)
        for change in [dict(feedback='The query executed successfully.'),dict(feedback='I ran your SQL to verify it.'),dict(total_score=10),dict(assessment={**value['assessment'],'round':'BEHAVIORAL'}),dict(evidence=[{**e,'quote':'fabricated evidence'} for e in value['evidence']])]:
            with self.subTest(change=change),self.assertRaises(ValueError):validate_assessment({**value,**change},request)
        validate_assessment({**value,'feedback':'The query was not executed; reasoning is assessed only.'},request)

    def test_smoke_default_is_a_content_free_dry_run_with_no_sdk_or_settings_import(self):
        path=Path(__file__).resolve().parents[1]/'benchmarks/smoke_modes.py'
        result=subprocess.run([sys.executable,'-B',str(path),'--dry-run'],capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,0,result.stderr)
        plan=json.loads(result.stdout)
        self.assertEqual(plan['maximum_provider_calls'],3)
        self.assertFalse(plan['provider_verified'])
        self.assertEqual(plan['mode'],'DRY_RUN_NO_CREDENTIAL_READ_NO_PROVIDER_CALLS')
        spec=importlib.util.spec_from_file_location('mode_smoke_test',path);module=importlib.util.module_from_spec(spec)
        original=builtins.__import__
        def guarded(name,*args,**kwargs):
            if name=='app.core.config' or name.startswith('google'): raise AssertionError('Dry run attempted provider/settings import')
            return original(name,*args,**kwargs)
        with patch('builtins.__import__',side_effect=guarded),contextlib.redirect_stdout(io.StringIO()):
            spec.loader.exec_module(module)
            with patch.object(module,'execute',side_effect=AssertionError('Dry run attempted execution')):
                self.assertEqual(module.main(['--dry-run']),0)
        self.assertEqual(module.plan(next(c for c in load_cases()['cases'] if c['id']=='sql-joins-partial'))['maximum_attempts_per_call'],1)

    def test_opt_in_pipeline_has_three_bounded_mock_calls_and_keeps_seed_evaluation_separate(self):
        import test_contracts  # Existing no-network/provider bootstrap.
        from app.services import dialogue_language, answer_evaluator
        path=Path(__file__).resolve().parents[1]/'benchmarks/smoke_modes.py'
        spec=importlib.util.spec_from_file_location('mode_smoke_mock',path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        case=next(c for c in load_cases()['cases'] if c['id']=='sql-joins-partial');quote=case['answer'][:60]
        request=dialogue_for(case)
        primary=dict(contract_version='dialogue-language-v1',intent='PRIMARY',question={**evaluation_for(case).question.model_dump(),'question':'Why do unmatched rows and null values matter in a SQL left join?'},source_refs=[],focus_dimension=None,focus_quote=None)
        evaluation=dict(scores=dict(technical_accuracy=2,completeness=1,reasoning=1,clarity=1),strengths=[],improvements=['Explain unmatched rows.'],feedback='Explain null rows and their effect on counting.',evidence=[dict(kind='feedback',index=0,dimension='reasoning',quote=quote),dict(kind='improvement',index=0,dimension='completeness',quote=quote)],assessment=dict(round='SQL',rubric_version='round-anchors-v2',prompt_version='round-evaluation-v2',uncertainty='HIGH',uncertainty_code='LIMITED_DETAIL'))
        probe={**primary,'intent':'FOLLOW_UP','question':{**primary['question'],'question':case['followup_question']},'focus_dimension':'completeness','focus_quote':quote}
        client=MagicMock();client.interactions.create.side_effect=[SimpleNamespace(output_text=json.dumps(v)) for v in [primary,evaluation,probe]]
        config=SimpleNamespace(settings=SimpleNamespace(gemini_api_key='synthetic-not-a-real-key'))
        with tempfile.TemporaryDirectory(prefix='mode-smoke-test-') as directory,patch.dict(sys.modules,{'app.core.config':config}),patch('google.genai.Client',return_value=client) as factory,patch.object(dialogue_language,'client'),patch.object(answer_evaluator,'client'):
            output=Path(directory)/'synthetic.json'
            summary=module.execute(case,output);saved=json.loads(output.read_text())
            self.assertEqual(summary['attempted_provider_calls'],3);self.assertEqual(client.interactions.create.call_count,3);client.close.assert_called_once()
            self.assertEqual(factory.call_args.kwargs['http_options'].retry_options.attempts,1)
            self.assertEqual(saved['fixed_seed_question']['question'],case['question']);self.assertNotEqual(saved['primary']['question']['question'],case['question'])
            self.assertFalse(saved['application_journey_verified']);self.assertEqual(saved['human_semantic_review'],'PENDING')
