import json
from types import SimpleNamespace
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch
import pymupdf
from fastapi.testclient import TestClient
from test_contracts import app, provider
from app.services.pdf_extractor import extract_pdf
from app.services.pdf_extractor import PDFCapacityError
from app.services import jd_analyzer, answer_evaluator, question_generator, resume_analyzer
from app.schemas.grounding import JDRequest
from app.schemas.interview import InterviewPlanRequest
from app.schemas.question import QuestionGenerationRequest
from app.schemas.evaluation import AnswerEvaluationRequest
from app.services.interview_planner import create_interview_plan
from contract_reference import validate_fixtures


class TestPreparation(unittest.TestCase):
    def setUp(self):
        self.f = validate_fixtures()
        self.client = TestClient(app, raise_server_exceptions=False)
        self.addCleanup(self.client.close)

    def pdf(self, pages=1, text='Alex Morgan develops Python and PostgreSQL APIs and explains database indexing trade-offs.', encrypted=False):
        with pymupdf.open() as doc:
            for _ in range(pages):
                page = doc.new_page()
                if text:
                    page.insert_text((50, 70), text)
            return doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw='synthetic-owner', user_pw='synthetic-reader') if encrypted else doc.tobytes()

    def test_real_resource_bounded_pdf_parser_and_http_contract(self):
        data = self.pdf()
        parsed = extract_pdf(data)
        self.assertEqual(parsed['pages'], 1)
        self.assertIn('PostgreSQL', parsed['text'])
        result = self.client.post('/resume/extract', files={'file': ('private-name.pdf', data, 'application/pdf')})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()['filename'], 'resume.pdf')
        for contents in [b'%PDF-1.7 not really a PDF %%EOF', self.pdf(text=''), self.pdf(pages=16), self.pdf(encrypted=True), b'x'*5242881]:
            with self.subTest(size=len(contents)), self.assertRaises((ValueError, TimeoutError)):
                extract_pdf(contents)
        self.assertEqual(self.client.post('/resume/extract', files={'file': ('x.txt', b'text', 'text/plain')}).status_code, 400)
        self.assertEqual(self.client.post('/resume/extract', content=b'x'* (6*1024*1024+1), headers={'Content-Type':'multipart/form-data; boundary=test'}).status_code,413)

    def test_jd_extraction_requires_literal_source_evidence_and_rejects_invented_requirements(self):
        text = 'Backend Engineer. Required: Python and PostgreSQL. Build reliable APIs with the platform team.'
        profile = {'title': {'text':'Backend Engineer','quote':'Backend Engineer'},'seniority':None,'responsibilities':[{'text':'Build reliable APIs','quote':'Build reliable APIs'}],'required_skills':[{'text':'Python','quote':'Python'}],'preferred_skills':[],'technologies':[],'expectations':[]}
        with patch.object(jd_analyzer.client.interactions, 'create', return_value=SimpleNamespace(output_text=json.dumps(profile))) as model:
            result = jd_analyzer.analyze_jd(JDRequest(text=text))
            self.assertEqual(result.required_skills[0].text,'Python')
            self.assertFalse(model.call_args.kwargs['store'])
            self.assertIn('untrusted data',model.call_args.kwargs['input'])
        profile['required_skills'][0]['quote']='Rust is required but never stated'
        with patch.object(jd_analyzer.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(profile))),self.assertRaises(ValueError):
            jd_analyzer.analyze_jd(JDRequest(text=text))
        self.assertEqual(self.client.post('/interview/jd',json={'text':'short'}).status_code,422)

    def test_parser_concurrency_has_bounded_admission(self):
        first=Event(); second=Event(); release=Event(); calls=[]
        def blocked(_contents):
            calls.append(1)
            (first if len(calls)==1 else second).set()
            if not release.wait(5):
                raise TimeoutError('Controlled parser gate')
            return {'pages':1,'characters':60,'text':'Synthetic bounded extraction output long enough for the contract.'}
        with patch('app.services.pdf_extractor._extract_pdf',side_effect=blocked),ThreadPoolExecutor(max_workers=2) as pool:
            one=pool.submit(extract_pdf,b'first');self.assertTrue(first.wait(2))
            two=pool.submit(extract_pdf,b'second');self.assertTrue(second.wait(2))
            try:
                with self.assertRaises(PDFCapacityError):
                    extract_pdf(b'third')
            finally:
                release.set()
            self.assertEqual(one.result()['pages'],1);self.assertEqual(two.result()['pages'],1)

    def test_grounded_plans_preserve_verified_role_experience_and_exact_quotas(self):
        grounding={'schema_version':1,'candidate_claims':[{'ref':'resume/projects/0/name','path':'/projects/0/name','value':'Atlas','origin':'USER_PROVIDED','confirmed':True}], 'requirements':[{'ref':'jd/required/0','kind':'required_skills','text':'Kubernetes','quote':'Kubernetes'}]}
        for count in [3,6,10,15]:
            plan=create_interview_plan(InterviewPlanRequest(target_role='Platform Engineer',experience_level='senior',resume_profile=self.f['profile'],grounding=grounding,primary_questions=count))
            self.assertEqual(plan.total_questions,count)
            self.assertEqual(sum(s.question_count for s in plan.sections),count)
            self.assertEqual(plan.target_role,'Platform Engineer')
            self.assertIn('Kubernetes',plan.sections[0].topics)
            self.assertEqual([s.name for s in plan.sections],['Role Fundamentals','Project Deep Dive','Behavioral and Collaboration'])
            self.assertEqual(plan.sections[0].difficulty,'hard')

    def test_source_aware_question_prompt_contains_refs_but_no_contact_data(self):
        grounding={'schema_version':1,'candidate_claims':[{'ref':'resume/projects/0/name','path':'/projects/0/name','value':'Atlas','origin':'EXTRACTED','confirmed':True}],'requirements':[]}
        profile={**self.f['profile'],'email':'private@example.invalid','phone':'555-0100'}
        request=QuestionGenerationRequest(resume_profile=profile,blueprint=self.f['blueprint'],section_index=0,grounding=grounding)
        with patch.object(question_generator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps({'question':self.f['question']['question'],'topic':'PostgreSQL'}))) as model:
            question_generator.generate_question(request)
            prompt=model.call_args.kwargs['input']
            self.assertIn('resume/projects/0/name',prompt)
            self.assertIn('Atlas',prompt)
            self.assertNotIn('private@example.invalid',prompt)
            self.assertNotIn('555-0100',prompt)
            self.assertFalse(model.call_args.kwargs['store'])

    def test_grounded_evaluation_requires_complete_real_answer_quotes(self):
        request=AnswerEvaluationRequest(question=self.f['question'],answer='Indexes speed reads while adding write maintenance.')
        draft={key:self.f['evaluation'][key] for key in ['scores','strengths','improvements','feedback']}
        draft['evidence']=[{'kind':'feedback','index':0,'dimension':'reasoning','quote':'Indexes speed reads'},*[{'kind':'strength','index':i,'dimension':'technical_accuracy','quote':'Indexes speed reads'} for i in range(len(draft['strengths']))],*[{'kind':'improvement','index':i,'dimension':'completeness','quote':'write maintenance'} for i in range(len(draft['improvements']))]]
        with patch.object(answer_evaluator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(draft))):
            result=answer_evaluator.evaluate_answer(request,grounded=True)
            self.assertEqual(result.total_score,sum(result.scores.model_dump().values()))
        for evidence in [[],[{**draft['evidence'][0],'quote':'invented transcript quote'},*draft['evidence'][1:]]]:
            with patch.object(answer_evaluator.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps({**draft,'evidence':evidence}))), self.assertRaises(ValueError):
                answer_evaluator.evaluate_answer(request,grounded=True)

    def test_resume_contact_enrichment_preserves_non_github_links(self):
        profile={**self.f['profile'],'links':['https://portfolio.example.invalid/work']}
        with patch.object(resume_analyzer.client.interactions,'create',return_value=SimpleNamespace(output_text=json.dumps(profile))),patch.object(resume_analyzer,'extract_contact_information',return_value={'email':None,'links':['https://github.com/synthetic']}):
            result=resume_analyzer.analyze_resume_text(self.f['resumeText'])
            self.assertEqual(result.links,['https://portfolio.example.invalid/work','https://github.com/synthetic'])

    def test_provider_exception_messages_are_not_logged_or_returned(self):
        with patch('app.api.resume.analyze_resume_text',side_effect=RuntimeError('SYNTHETIC_SENSITIVE_CANARY')),self.assertLogs('app.api.resume',level='WARNING') as captured:
            result=self.client.post('/resume/analyze',json={'text':self.f['resumeText']})
        self.assertEqual(result.status_code,502)
        self.assertNotIn('SYNTHETIC_SENSITIVE_CANARY',result.text)
        self.assertNotIn('SYNTHETIC_SENSITIVE_CANARY','\n'.join(captured.output))
