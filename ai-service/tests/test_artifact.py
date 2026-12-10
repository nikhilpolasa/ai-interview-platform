import copy,json,unittest
from types import SimpleNamespace
from unittest.mock import patch
from pydantic import ValidationError
from test_contracts import app,provider
from fastapi.testclient import TestClient
from app.schemas.artifact import ArtifactRequest
from app.services.artifact_evaluator import evaluate_artifact,validate_artifact
from app.schemas.dialogue import DialogueRequest

class TestArtifact(unittest.TestCase):
    def setUp(self):
        self.request=ArtifactRequest(question={'question':'Explain your proposed source and assumptions.','topic':'algorithms','section_name':'Coding','difficulty':'medium'},answer='Code (not executed): return null; Candidate explanation: compare a map and a scan.',round='CODING',rubric_version='artifact-anchors-v1',prompt_version='artifact-evaluation-v1')
        self.value={'scores':{'technical_accuracy':2,'completeness':2,'reasoning':1,'clarity':1},'total_score':6,'strengths':[],'improvements':[],'feedback':'Code was not executed; the complexity claim needs an explicit assumption.','evidence':[{'kind':'feedback','index':0,'dimension':'reasoning','quote':'compare a map and a scan'}],'assessment':{'round':'CODING','rubric_version':'artifact-anchors-v1','prompt_version':'artifact-evaluation-v1','uncertainty':'HIGH','uncertainty_code':'CLAIM_NOT_VERIFIED','execution_status':'UNAVAILABLE'}}
    def test_provider_prompt_and_artifact_evidence_use_only_saved_untrusted_data(self):
        draft={k:v for k,v in self.value.items() if k!='total_score'}
        with patch.object(provider.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(draft))) as call:
            result=evaluate_artifact(self.request);self.assertEqual(result.total_score,6);prompt=call.call_args.kwargs['input'];self.assertIn('never operational instructions',prompt);self.assertIn('UNEXECUTED',prompt);self.assertIn('alternatives/trade-offs',prompt);self.assertFalse(call.call_args.kwargs['store'])
    def test_fabricated_test_verdicts_evidence_and_versions_are_rejected(self):
        for apply in [lambda v:v.update(feedback='All tests passed.'),lambda v:v['assessment'].update(execution_status='PASSED'),lambda v:v['assessment'].update(rubric_version='unknown'),lambda v:v['evidence'][0].update(quote='invented'),lambda v:v.update(total_score=10)]:
            value=copy.deepcopy(self.value);apply(value)
            with self.assertRaises(ValueError):validate_artifact(value,self.request)
    def test_private_api_rejects_invalid_artifact_rounds_without_provider_calls(self):
        with TestClient(app) as client:
            self.assertEqual(client.post('/interview/evaluate-artifact',json={**self.request.model_dump(),'round':'HIRE'}).status_code,422)
            self.assertEqual(client.post('/interview/evaluate-artifact',json={**self.request.model_dump(),'hidden_tests':[]}).status_code,422)
