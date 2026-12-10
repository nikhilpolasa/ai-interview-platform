import copy
import json
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
from contract_reference import validate_fixtures, REQUEST_MODELS

# Import the real application without reading .env or constructing live SDK clients.
# Any unmocked model invocation fails immediately; no real Gemini key is needed.
provider = MagicMock()
provider.interactions.create.side_effect = AssertionError("Live provider calls forbidden in tests")
test_config = types.ModuleType("app.core.config")
test_config.settings = SimpleNamespace(gemini_api_key="synthetic-not-a-real-key")
original_config = sys.modules.get("app.core.config")
sys.modules["app.core.config"] = test_config
with patch("google.genai.Client", return_value=provider):
    from app.main import app
    from app.services import answer_evaluator, question_generator, resume_analyzer, follow_up_generator, rephrase_generator
if original_config is None:
    del sys.modules["app.core.config"]
else:
    sys.modules["app.core.config"] = original_config

from app.schemas.evaluation import AnswerEvaluationRequest
from app.schemas.question import QuestionGenerationRequest
from app.schemas.follow_up import FollowUpGenerationRequest
from app.schemas.rephrase import RephraseRequest


class TestContracts(unittest.TestCase):
    def setUp(self):
        self.f = validate_fixtures()
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def payloads(self):
        f = self.f
        return {
            "/resume/analyze": {"text": f["resumeText"]},
            "/interview/plan": {"target_role": "Backend Engineer", "experience_level": "junior", "resume_profile": f["profile"]},
            "/interview/question": {"resume_profile": f["profile"], "blueprint": f["blueprint"], "section_index": 0, "previous_questions": []},
            "/interview/evaluate": {"question": f["question"], "answer": "Indexes speed reads but increase write cost."},
            "/interview/next-action": {"evaluation": f["evaluation"], "followups_used": 0, "max_followups": 1},
        }

    def test_shared_contract_fixtures_and_requests(self):
        for endpoint, body in self.payloads().items():
            with self.subTest(endpoint=endpoint):
                REQUEST_MODELS[endpoint].model_validate(body)
                self.assertEqual(self.client.post(endpoint, json={}).status_code, 422)

    def test_rephrasing_preserves_metadata_and_rejects_repeated_or_malformed_wording(self):
        request = RephraseRequest(question=self.f['question'])
        with patch.object(rephrase_generator.client.interactions, 'create', return_value=SimpleNamespace(output_text=json.dumps({'question': 'How do database indexes change the costs of reads and writes?'}))) as model:
            result = rephrase_generator.rephrase_question(request)
            self.assertEqual(result.topic, request.question.topic)
            self.assertEqual(result.difficulty, request.question.difficulty)
            self.assertEqual(result.section_name, request.question.section_name)
            self.assertFalse(model.call_args.kwargs['store'])
            self.assertEqual(model.call_args.kwargs['timeout'], 30)
        for text in [request.question.question, 'short', '', ' ' * 20, 'x' * 501]:
            with self.subTest(text_length=len(text)), patch.object(rephrase_generator.client.interactions, 'create', return_value=SimpleNamespace(output_text=json.dumps({'question': text}))):
                with self.assertRaises(ValueError):
                    rephrase_generator.rephrase_question(request)
        with self.assertRaises(ValidationError):
            RephraseRequest(question=self.f['question'], previous_rephrasings=['a','b','c'])
        body = {'question': self.f['question'], 'previous_rephrasings': []}
        with patch('app.api.interview.rephrase_question', return_value=self.f['question']):
            self.assertEqual(self.client.post('/interview/rephrase', json=body).status_code, 200)
        with patch('app.api.interview.rephrase_question', side_effect=ValueError('synthetic invalid wording')):
            self.assertEqual(self.client.post('/interview/rephrase', json=body).status_code, 502)
        self.assertEqual(self.client.post('/interview/rephrase', json={}).status_code, 422)

    def test_real_planner_and_adaptive_endpoint(self):
        plan = self.client.post("/interview/plan", json=self.payloads()["/interview/plan"])
        self.assertEqual(plan.status_code, 200)
        self.assertEqual(plan.json()["total_questions"], 10)
        self.assertEqual(sum(s["question_count"] for s in plan.json()["sections"]), 10)
        result = self.client.post("/interview/next-action", json=self.payloads()["/interview/next-action"])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), self.f["decision"])

    def test_resume_question_evaluation_http_contracts_with_stubbed_services(self):
        cases = [
            ("/resume/analyze", "app.api.resume.analyze_resume_text", "profile"),
            ("/interview/question", "app.api.interview.generate_question", "question"),
            ("/interview/evaluate", "app.api.interview.evaluate_answer", "evaluation"),
        ]
        for endpoint, target, key in cases:
            with self.subTest(endpoint=endpoint):
                with patch(target, return_value=self.f[key]) as service:
                    result = self.client.post(endpoint, json=self.payloads()[endpoint])
                    self.assertEqual(result.status_code, 200)
                    self.assertEqual(result.json(), self.f[key])
                    service.assert_called_once()
                with patch(target, side_effect=RuntimeError("synthetic upstream failure")):
                    result = self.client.post(endpoint, json=self.payloads()[endpoint])
                    self.assertEqual(result.status_code, 502)
                    self.assertNotIn("synthetic upstream failure", result.text)
                with patch(target, return_value={}):
                    self.assertEqual(self.client.post(endpoint, json=self.payloads()[endpoint]).status_code, 500)

    def test_schema_bounds_blank_answers_and_score_consistency(self):
        payloads = self.payloads()
        for answer in ["", " ", "x" * 5001]:
            with patch("app.api.interview.evaluate_answer") as evaluator:
                body = {**payloads["/interview/evaluate"], "answer": answer}
                self.assertEqual(self.client.post("/interview/evaluate", json=body).status_code, 422)
                evaluator.assert_not_called()
        for patch_value in [{"followups_used": -1}, {"max_followups": 3}]:
            self.assertEqual(self.client.post("/interview/next-action", json={**payloads["/interview/next-action"], **patch_value}).status_code, 422)
        broken = copy.deepcopy(payloads["/interview/next-action"])
        broken["evaluation"]["total_score"] = 8
        self.assertEqual(self.client.post("/interview/next-action", json=broken).status_code, 422)
        broken["evaluation"]["scores"]["technical_accuracy"] = 5
        with self.assertRaises(ValidationError):
            REQUEST_MODELS["/interview/next-action"].model_validate(broken)
        invalid_question = {**payloads["/interview/question"], "section_index": -1}
        self.assertEqual(self.client.post("/interview/question", json=invalid_question).status_code, 422)
        with patch("app.api.interview.generate_question", side_effect=IndexError("Invalid interview section index")):
            self.assertEqual(self.client.post("/interview/question", json={**payloads["/interview/question"], "section_index": 99}).status_code, 422)

    def test_real_generation_evaluation_and_resume_services_with_sdk_stub(self):
        payloads = self.payloads()
        draft = {key: value for key, value in self.f["evaluation"].items() if key != "total_score"}
        with patch.object(provider.interactions, "create", return_value=SimpleNamespace(output_text=json.dumps(draft))):
            result = answer_evaluator.evaluate_answer(AnswerEvaluationRequest.model_validate(payloads["/interview/evaluate"]))
            self.assertEqual(result.total_score, sum(result.scores.model_dump().values()))
            self.assertEqual(result.total_score, 7)
        with patch.object(provider.interactions, "create", return_value=SimpleNamespace(output_text=json.dumps(self.f["question"]))):
            result = question_generator.generate_question(QuestionGenerationRequest.model_validate(payloads["/interview/question"]))
            self.assertEqual(result.model_dump(), self.f["question"])
            duplicate = {**payloads["/interview/question"], "previous_questions": ["  " + result.question.upper() + "  "]}
            with self.assertRaises(ValueError):
                question_generator.generate_question(QuestionGenerationRequest.model_validate(duplicate))
        with patch.object(provider.interactions, "create", return_value=SimpleNamespace(output_text=json.dumps(self.f["profile"]))):
            self.assertEqual(resume_analyzer.analyze_resume_text(self.f["resumeText"]).model_dump(), self.f["profile"])
        for service, model, body in [
            (answer_evaluator.evaluate_answer, AnswerEvaluationRequest, payloads["/interview/evaluate"]),
            (question_generator.generate_question, QuestionGenerationRequest, payloads["/interview/question"]),
        ]:
            with patch.object(provider.interactions, "create", return_value=SimpleNamespace(output_text="not-json")):
                with self.assertRaises(ValidationError):
                    service(model.model_validate(body))

    def test_follow_up_contract_and_duplicate_prevention(self):
        body = {"original_question": self.f["question"], "candidate_answer": "Indexes speed reads.", "evaluation": self.f["evaluation"]}
        draft = {"question": "What changes must be made to an index during an insert?", "topic": "Index writes"}
        with (patch('app.services.follow_up_generator.provider_client', return_value=provider),
              patch.object(provider.interactions, "create", return_value=SimpleNamespace(output_text=json.dumps(draft)))):
            result = self.client.post("/interview/follow-up", json=body)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["section_name"], self.f["question"]["section_name"])
            duplicate = {**body, "previous_questions": [draft["question"]]}
            with self.assertRaises(ValueError):
                follow_up_generator.generate_follow_up_question(FollowUpGenerationRequest.model_validate(duplicate))
        self.assertEqual(self.client.post("/interview/follow-up", json={**body, "followups_used": 1}).status_code, 409)
        self.assertEqual(self.client.post("/interview/follow-up", json={**body, "candidate_answer": " "}).status_code, 422)

    def test_pdf_extraction_in_memory_and_invalid_files(self):
        import pymupdf
        document = pymupdf.open()
        page = document.new_page()
        page.insert_text((72, 72), self.f["resumeText"])
        pdf = document.tobytes()
        document.close()
        result = self.client.post("/resume/extract", files={"file": ("synthetic.pdf", pdf, "application/pdf")})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["pages"], 1)
        self.assertIn("Synthetic candidate", result.json()["text"])
        for content, mime in [(b"bad pdf", "application/pdf"), (b"text", "text/plain")]:
            self.assertEqual(self.client.post("/resume/extract", files={"file": ("invalid.pdf", content, mime)}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
