"""Bounded Gemini transport shared by the private service and the one-shot adapter."""

from contextlib import closing, contextmanager
import json
from threading import Lock
from types import SimpleNamespace

import httpx
from google import genai
from google.genai import types

GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com'
GEMINI_ENDPOINT = GEMINI_ORIGIN + '/v1beta/interactions'

MAX_RESPONSE = 256_000
MAX_REQUEST = 128_000
MAX_OUTPUT_TOKENS = 4096
INTERVIEW_MODEL = 'gemini-3.5-flash-lite'


class GeminiDispatchError(RuntimeError):
    def __init__(self, code: int | None = None):
        super().__init__('The single Gemini dispatch failed')
        self.code = code


class SingleRequestTransport(httpx.BaseTransport):
    def __init__(self, downstream: httpx.BaseTransport, on_dispatch, on_complete=lambda: None,
                 *, allowed_model=INTERVIEW_MODEL):
        self.downstream = downstream
        self.on_dispatch = on_dispatch
        self.on_complete = on_complete
        self.allowed_model = allowed_model
        self.dispatched = False
        self.lock = Lock()

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        with self.lock:
            if self.dispatched or request.method != 'POST' or str(request.url) != GEMINI_ENDPOINT:
                raise RuntimeError('Gemini request outside the one-request authorization')
            raw = request.read()
            if len(raw) > MAX_REQUEST:
                raise RuntimeError('Gemini request exceeded its input bound')
            body = json.loads(raw)
            if (body.get('model') != self.allowed_model or body.get('store') is not False
                    or body.get('stream') or body.get('background') or body.get('tools') or body.get('previous_interaction_id')
                    or not isinstance(body.get('input'), str)
                    or body.get('generation_config', {}).get('max_output_tokens') != MAX_OUTPUT_TOKENS):
                raise RuntimeError('Gemini request exceeded its model or generation authorization')
            self.dispatched = True
            self.on_dispatch()
        try:
            with closing(self.downstream.handle_request(request)) as response:
                # Stop before the SDK can retry an error response or a failed body read.
                if not response.is_success:
                    raise GeminiDispatchError(response.status_code)
                body = bytearray()
                for chunk in response.iter_bytes():
                    if len(body) + len(chunk) > MAX_RESPONSE:
                        raise GeminiDispatchError()
                    body.extend(chunk)
                headers = {name: value for name, value in response.headers.items()
                           if name not in ('content-encoding', 'content-length', 'transfer-encoding')}
                return httpx.Response(response.status_code, content=bytes(body), headers=headers)
        except httpx.TransportError:
            raise GeminiDispatchError() from None
        finally:
            self.on_complete()

    def close(self):
        self.downstream.close()


@contextmanager
def bounded_gemini(api_key: str, transport: SingleRequestTransport):
    with httpx.Client(transport=transport, follow_redirects=False, trust_env=False,
                      headers={'Accept-Encoding': 'identity'}) as http_client:
        with genai.Client(
            api_key=api_key,
            vertexai=False,
            http_options=types.HttpOptions(
                base_url=GEMINI_ORIGIN,
                api_version='v1beta',
                httpx_client=http_client,
                retry_options=types.HttpRetryOptions(attempts=0),
            ),
        ) as provider:
            def create(**kwargs):
                config = {**kwargs.pop('generation_config', {}), 'max_output_tokens': MAX_OUTPUT_TOKENS}
                return provider.interactions.create(**kwargs, generation_config=config)

            yield SimpleNamespace(interactions=SimpleNamespace(create=create))

