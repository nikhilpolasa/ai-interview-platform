"""Own one private loopback listener and exit when the launcher closes stdin."""
from datetime import datetime, timezone
import os
import socket
import sys
from threading import Lock, Thread

import httpx
import uvicorn

from app import interview_provider
from app.main import app


class PilotDispatchGate:
    def __init__(self, authorized, deadline, clock, on_dispatch):
        self.authorized = authorized
        self.deadline = deadline
        self.clock = clock
        self.on_dispatch = on_dispatch
        self.count = 0
        self.lock = Lock()

    def reserve(self):
        with self.lock:
            if not self.authorized or self.count >= 6 or self.clock() >= self.deadline:
                raise RuntimeError('Pilot provider dispatch blocked')
            self.count += 1
            self.on_dispatch()


def main():
    mode = sys.argv[1:]
    if mode not in [['check'], ['authorized']]:
        return 1
    real_transport = httpx.HTTPTransport
    deadline = float(os.environ['APERTURE_PILOT_DEADLINE'])
    gate = PilotDispatchGate(mode == ['authorized'], deadline, lambda: datetime.now(timezone.utc).timestamp(),
                             lambda: print('DISPATCH', flush=True))

    class PilotTransport(real_transport):
        def handle_request(self, request):
            gate.reserve()
            return super().handle_request(request)

    interview_provider.httpx.HTTPTransport = PilotTransport
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        listener.listen(16)
        server = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level='critical', timeout_graceful_shutdown=3))

        def monitor():
            sys.stdin.buffer.read(1)
            server.should_exit = True

        Thread(target=monitor, daemon=True).start()
        print('PORT ' + str(listener.getsockname()[1]), flush=True)
        server.run(sockets=[listener])
    return 0


if __name__ == '__main__':
    sys.exit(main())
