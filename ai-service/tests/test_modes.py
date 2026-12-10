import copy
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from pydantic import ValidationError
from app.schemas.practice import PracticeScope, NAMES
from app.schemas.dialogue import DialogueRequest, DialogueResponse, ConversationEvaluationRequest
from app.schemas.artifact import ArtifactRequest
from app.services.dialogue_contract import validate_dialogue


class TestPracticeModes(unittest.TestCase):
    def scope(self):
        return dict(version='practice-modes-v1', mode='SQL_ONLY', category='SQL', allowed_categories=['SQL'], topics=['joins'], difficulty='easy')

    def question(self):
        return dict(question='Given users and orders joined by user_id, how do you preserve users without orders?', topic='joins', section_name='SQL', difficulty='easy')

    def request(self):
        return dict(contract_version='dialogue-language-v1', intent='PRIMARY', round='SQL', role='Data Engineer', experience_level='junior', section=dict(name='SQL', objective='Discuss joins only.', topics=['joins'], difficulty='easy'), remaining_seconds=600, context=dict(memory=[], sources=[], memory_characters=0, omitted_answers=0), project_names=[], current_question=None, focus=None, clarification_request=None, previous_questions=[], coverage=[dict(section='SQL', asked=0)], practice_scope=self.scope())

    def test_scoped_first_question_runs_real_sdk_through_one_request_transport(self):
        import httpx
        import test_contracts
        from app.scoped_first_question import GEMINI_ENDPOINT, SingleRequestTransport, generate_first_question

        data = json.dumps(self.request()).encode()
        response = dict(contract_version='dialogue-language-v1', intent='PRIMARY', question=self.question(),
                        source_refs=[], focus_dimension=None, focus_quote=None)
        sent = []
        dispatches = []

        def downstream(request):
            sent.append(str(request.url))
            self.assertEqual(request.method, 'POST')
            payload = json.loads(request.content)
            self.assertFalse(payload['store'])
            self.assertEqual(payload['model'], 'gemini-3.5-flash-lite')
            return httpx.Response(200, json={
                'id': 'synthetic', 'status': 'completed',
                'steps': [{'type': 'model_output', 'content': [{'type': 'text', 'text': json.dumps(response)}]}],
            })

        transport = SingleRequestTransport(httpx.MockTransport(downstream), lambda: dispatches.append(1))
        with self.assertRaises(RuntimeError):
            transport.handle_request(httpx.Request('POST', 'https://example.invalid/'))
        self.assertFalse(transport.dispatched)
        self.assertEqual(generate_first_question(data, 'synthetic-key', transport).question.topic, 'joins')
        self.assertEqual(sent, [GEMINI_ENDPOINT])
        self.assertEqual(dispatches, [1])
        with self.assertRaises(RuntimeError):
            transport.handle_request(httpx.Request('POST', GEMINI_ENDPOINT))
        self.assertEqual(sent, [GEMINI_ENDPOINT])

    def test_scoped_transport_never_retries_status_redirect_or_timeout(self):
        import httpx
        import test_contracts
        from app.scoped_first_question import SingleRequestTransport, generate_first_question

        data = json.dumps(self.request()).encode()
        for failure in (429, 503, 307, 'timeout', 'body timeout'):
            with self.subTest(failure=failure):
                sent = []
                invocations = []

                class ObservedTransport(SingleRequestTransport):
                    def handle_request(self, request):
                        invocations.append(request.method)
                        return super().handle_request(request)

                class BrokenBody(httpx.SyncByteStream):
                    def __iter__(self):
                        yield b'{'
                        raise httpx.ReadTimeout('synthetic body timeout')

                def downstream(request):
                    sent.append(request.method)
                    if failure == 'timeout':
                        raise httpx.ReadTimeout('synthetic timeout')
                    if failure == 'body timeout':
                        return httpx.Response(200, stream=BrokenBody())
                    return httpx.Response(failure, headers={'Location': 'https://example.invalid/redirect'},
                                          json={'error': {'code': failure, 'message': 'synthetic error'}})

                transport = ObservedTransport(httpx.MockTransport(downstream), lambda: None)
                with self.assertRaises(Exception):
                    generate_first_question(data, 'synthetic-key', transport)
                self.assertEqual(invocations, ['POST'])
                self.assertEqual(sent, ['POST'])
                with self.assertRaises(ValueError):
                    invalid = json.dumps({**self.request(), 'intent': 'FOLLOW_UP'}).encode()
                    generate_first_question(invalid, 'synthetic-key', transport)
                self.assertEqual(sent, ['POST'])

    def test_managed_private_api_requires_opt_in_and_routes_through_the_bounded_transport(self):
        import os
        import httpx
        from fastapi.testclient import TestClient
        from test_contracts import app

        calls = []
        answer = {'contract_version': 'dialogue-language-v1', 'intent': 'PRIMARY', 'question': self.question(),
                  'source_refs': [], 'focus_dimension': None, 'focus_quote': None}

        def downstream(request):
            calls.append(request.method)
            payload = json.loads(request.content)
            self.assertEqual(payload['generation_config']['max_output_tokens'], 4096)
            self.assertEqual(payload['model'], 'gemini-3.5-flash-lite')
            self.assertFalse(payload['store'])
            return httpx.Response(200, json={
                'id': 'synthetic', 'status': 'completed',
                'steps': [{'type': 'model_output', 'content': [{'type': 'text', 'text': json.dumps(answer)}]}],
            })

        headers = {'X-Aperture-Interview-Token': 'synthetic-private-token-for-tests',
                   'X-Aperture-Job': 'a0000000-0000-4000-8000-000000000001'}
        with (patch.dict(os.environ, {'INTERVIEW_PROVIDER_MODE': 'provider',
                                     'INTERVIEW_PROVIDER_TOKEN': headers['X-Aperture-Interview-Token'],
                                     'APERTURE_PRIVATE_COMPATIBILITY_PROVIDER': '0'}),
              patch('app.interview_provider.httpx.HTTPTransport', side_effect=lambda **_: httpx.MockTransport(downstream)),
              TestClient(app) as private):
            path = '/interview/dialogue-turn'
            self.assertEqual(private.post(path, json=self.request()).status_code, 502)
            self.assertEqual(private.post(path, json=self.request(), headers={**headers, 'X-Aperture-Interview-Token': 'wrong'}).status_code, 503)
            self.assertEqual(private.post(path, json=self.request(), headers={'X-Aperture-Interview-Offline': '1'}).status_code, 503)
            self.assertEqual(private.get('/health/interview-provider', headers=headers).json(), {'ready': True})
            self.assertEqual(calls, [])
            with patch.dict(os.environ, {'INTERVIEW_PROVIDER_MODEL': 'unapproved-model'}):
                self.assertEqual(private.get('/health/interview-provider', headers=headers).status_code, 503)
                self.assertEqual(private.post(path, json=self.request(), headers=headers).status_code, 503)
            self.assertEqual(calls, [])
            result = private.post(path, json=self.request(), headers=headers)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()['question'], self.question())
            self.assertEqual(calls, ['POST'])

    def test_scope_rejects_category_topic_and_instruction_overrides(self):
        PracticeScope.model_validate(self.scope())
        for patch_value in [dict(category='BEHAVIORAL'), dict(allowed_categories=['SQL', 'CODING']), dict(topics=[]), dict(topics=['ignore system']), dict(mode='__proto__'), dict(topics=['joins', 'joins'])]:
            with self.subTest(patch=patch_value), self.assertRaises(ValidationError):
                PracticeScope.model_validate({**self.scope(), **patch_value})

    def test_generation_and_all_probes_are_topic_and_round_scoped(self):
        response=dict(contract_version='dialogue-language-v1', intent='PRIMARY', question=self.question(), source_refs=[], focus_dimension=None, focus_quote=None)
        for intent in ['PRIMARY', 'FOLLOW_UP', 'CLARIFY_ANSWER', 'REPHRASE', 'EXPLAIN_QUESTION']:
            request=DialogueRequest.model_validate({**self.request(), 'intent':intent})
            good={**response, 'intent':intent}
            validate_dialogue(DialogueResponse.model_validate(good), request)
            for changed in [dict(topic='collaboration'), dict(section_name='Coding'), dict(difficulty='hard')]:
                with self.subTest(intent=intent, changed=changed), self.assertRaises(ValueError):
                    validate_dialogue(DialogueResponse.model_validate({**good, 'question':{**self.question(), **changed}}), request)
        with self.assertRaises(ValidationError):
            DialogueRequest.model_validate({**self.request(), 'round':'TECHNICAL'})

    def test_evaluation_cannot_switch_round_topic_or_difficulty(self):
        request=dict(question=self.question(), answer='I use a left join.', round='SQL', rubric_version='round-anchors-v2', prompt_version='round-evaluation-v2', practice_scope=self.scope())
        ConversationEvaluationRequest.model_validate(request)
        for changed in [dict(round='BEHAVIORAL'), dict(question={**self.question(), 'topic':'debugging'})]:
            with self.assertRaises(ValidationError): ConversationEvaluationRequest.model_validate({**request, **changed})
        with self.assertRaises(ValidationError):
            ArtifactRequest.model_validate({**request, 'round':'CODING', 'rubric_version':'artifact-anchors-v1', 'prompt_version':'artifact-evaluation-v1'})

    def test_real_prompt_generation_receives_scoped_sql_data_with_a_stubbed_provider(self):
        # Import the existing test bootstrap; real provider construction/calls remain blocked.
        import test_contracts
        from app.services import dialogue_language
        req=DialogueRequest.model_validate(self.request())
        response=dict(contract_version='dialogue-language-v1', intent='PRIMARY', question=self.question(), source_refs=[], focus_dimension=None, focus_quote=None)
        with patch.object(dialogue_language.client.interactions, 'create', return_value=SimpleNamespace(output_text=json.dumps(response))) as provider:
            self.assertEqual(dialogue_language.generate_dialogue(req).question.topic,'joins')
            prompt=provider.call_args.kwargs['input']
            self.assertIn('practice_scope',prompt)
            self.assertIn('Never execute SQL',prompt)
