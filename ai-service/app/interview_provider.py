"""Private request admission for the supervised interview worker."""

from contextvars import ContextVar
from datetime import datetime, timezone
import hmac
import json
import os
import re
from time import monotonic

import httpx
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.provider_transport import INTERVIEW_MODEL, SingleRequestTransport, bounded_gemini

_disabled = object()
_scoped_client = ContextVar('interview_provider', default=None)
_operations = frozenset({
    '/resume/analyze', '/interview/plan', '/interview/question', '/interview/dialogue-turn',
    '/interview/evaluate', '/interview/evaluate-grounded', '/interview/evaluate-conversation',
    '/interview/evaluate-artifact', '/interview/next-action', '/interview/follow-up', '/interview/rephrase',
})
_deterministic = frozenset({'/interview/plan', '/interview/next-action'})


def provider_client(default):
    client = _scoped_client.get()
    if client is _disabled:
        raise RuntimeError('Provider processing is disabled for this request')
    return default if client is None else client


async def interview_provider_admission(request, call_next):
    if request.headers.get('x-aperture-interview-offline') is not None:
        return JSONResponse({'detail': 'Offline processing requires a deterministic substitute'}, status_code=503)
    token = request.headers.get('x-aperture-interview-token')
    expected = os.environ.get('INTERVIEW_PROVIDER_TOKEN', '')
    allowed_model = os.environ.get('INTERVIEW_PROVIDER_MODEL', INTERVIEW_MODEL)
    authorized = (token is not None and os.environ.get('INTERVIEW_PROVIDER_MODE') == 'provider'
                  and allowed_model == INTERVIEW_MODEL
                  and len(expected) >= 24 and hmac.compare_digest(token.encode(), expected.encode()))
    if request.method == 'GET' and request.url.path == '/health/interview-provider':
        return JSONResponse({'ready': authorized}, status_code=200 if authorized else 503)
    if token is None:
        compatibility = (os.environ.get('APERTURE_PRIVATE_COMPATIBILITY_PROVIDER') == '1'
                         and os.environ.get('INTERVIEW_PROVIDER_MODE') != 'provider')
        marker = _scoped_client.set(None if compatibility else _disabled)
        try:
            return await call_next(request)
        finally:
            _scoped_client.reset(marker)
    job_id = request.headers.get('x-aperture-job', '')
    if (not authorized or request.method != 'POST' or request.url.path not in _operations
            or not re.fullmatch(r'[0-9a-f-]{36}', job_id)):
        return JSONResponse({'detail': 'Provider processing is unavailable'}, status_code=503)
    if request.url.path in _deterministic:
        marker = _scoped_client.set(_disabled)
        try:
            return await call_next(request)
        finally:
            _scoped_client.reset(marker)

    def trace(stage, **fields):
        if os.environ.get('INTERVIEW_TRACE') == '1':
            print(json.dumps({'event': 'interview.provider', 'at': datetime.now(timezone.utc).isoformat(),
                              'stage': stage, 'jobId': job_id, **fields}), flush=True)

    sent_at = None

    def on_dispatch():
        nonlocal sent_at
        sent_at = monotonic()
        trace('gemini.request')

    def on_complete():
        if sent_at is not None:
            trace('gemini.finished', ms=round((monotonic() - sent_at) * 1000, 2))

    transport = SingleRequestTransport(httpx.HTTPTransport(retries=0, trust_env=False), on_dispatch, on_complete,
                                       allowed_model=allowed_model)
    with bounded_gemini(settings.gemini_api_key, transport) as provider:
        marker = _scoped_client.set(provider)
        try:
            return await call_next(request)
        finally:
            _scoped_client.reset(marker)
