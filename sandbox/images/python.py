#!/usr/local/bin/python3
"""Only run inside the isolated candidate container; not an isolation mechanism."""
import json
import sys

def main():
    try:
        raw = sys.stdin.buffer.read(32769)
        if len(raw) > 32768:
            raise ValueError()
        payload = json.loads(raw)
        if payload.get('protocol') != 1 or not isinstance(payload.get('code'), str) or len(payload['code']) > 3500 or not isinstance(payload.get('args'), list) or len(payload['args']) > 4:
            raise ValueError()
        namespace = {'__name__': '__candidate__'}
        exec(compile(payload['code'], '/work/solution.py', 'exec'), namespace)
        result = namespace['solve'](*payload['args'])
        sys.stdout.write(json.dumps({'protocol': 1, 'value': result}, allow_nan=False))
    except BaseException:
        sys.stderr.write('Candidate program failed.')
        sys.exit(1)

if __name__ == '__main__':
    main()
