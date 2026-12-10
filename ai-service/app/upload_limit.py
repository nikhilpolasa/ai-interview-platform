from starlette.responses import JSONResponse


class UploadTooLarge(Exception):
    pass


class PDFUploadLimit:
    """Bound multipart input before Starlette can spool the whole upload."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['path'] != '/resume/extract':
            return await self.app(scope, receive, send)
        limit = 6 * 1024 * 1024  # 5 MiB file plus bounded multipart overhead.
        headers = dict(scope.get('headers', []))
        try:
            too_large = int(headers.get(b'content-length', b'0')) > limit
        except ValueError:
            too_large = True
        if too_large:
            return await JSONResponse({'detail':'Upload exceeds allowed size'}, status_code=413)(scope,receive,send)
        size = 0
        started = False
        async def bounded_receive():
            nonlocal size
            message = await receive()
            size += len(message.get('body', b''))
            if size > limit:
                raise UploadTooLarge()
            return message
        async def track_send(message):
            nonlocal started
            if message['type'] == 'http.response.start':
                started = True
            await send(message)
        try:
            return await self.app(scope, bounded_receive, track_send)
        except UploadTooLarge:
            if not started:
                return await JSONResponse({'detail':'Upload exceeds allowed size'}, status_code=413)(scope,receive,send)
            raise
