"""Stdin/stdout adapter for one explicitly authorized first-question dispatch."""

import json
import sys

import httpx

from app.provider_transport import GEMINI_ENDPOINT, SingleRequestTransport, bounded_gemini
from app.schemas.dialogue import DialogueRequest
from app.services.dialogue_language import generate_dialogue

MAX_INPUT = 128_000

def generate_first_question(data: bytes, api_key: str, transport: SingleRequestTransport):
    if len(data) > MAX_INPUT:
        raise ValueError('Request exceeds input bound')
    request = DialogueRequest.model_validate_json(data)
    if (request.intent != 'PRIMARY' or not request.practice_scope or request.current_question
            or request.previous_questions or request.focus or request.clarification_request):
        raise ValueError('Request is outside first-question scope')
    with bounded_gemini(api_key, transport) as provider:
        return generate_dialogue(request, provider=provider)


def main():
    from app.core.config import settings

    transport = SingleRequestTransport(
        httpx.HTTPTransport(retries=0, trust_env=False),
        lambda: print('GEMINI_DISPATCH', file=sys.stderr, flush=True),
    )
    try:
        question = generate_first_question(sys.stdin.buffer.read(MAX_INPUT + 1), settings.gemini_api_key, transport)
        print(question.model_dump_json())
    except Exception as error:
        # No SDK diagnostics, candidate content, or provider response is emitted.
        code = getattr(error, 'code', None)
        numeric_code = code if type(code) is int and 400 <= code <= 599 else None
        print(json.dumps({'failure': type(error).__name__, 'httpStatus': numeric_code}))
        return 1
    finally:
        transport.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
