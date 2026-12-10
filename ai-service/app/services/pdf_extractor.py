import json
import os
from pathlib import Path
import subprocess
import sys
from threading import BoundedSemaphore

_slots = BoundedSemaphore(2)


class PDFCapacityError(Exception):
    pass


def extract_pdf(contents: bytes) -> dict:
    if not _slots.acquire(blocking=False):
        raise PDFCapacityError('Parser capacity unavailable')
    try:
        return _extract_pdf(contents)
    finally:
        _slots.release()


def _extract_pdf(contents: bytes) -> dict:
    if len(contents) > 5242880 or len(contents) < 20:
        raise ValueError('PDF size limit')
    # Parser has no provider credentials/configuration and no writable input file.
    environment = {key: value for key, value in os.environ.items() if key.upper() in {'SYSTEMROOT', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'LANG'}}
    result = subprocess.run([sys.executable, '-I', str(Path(__file__).with_name('pdf_worker.py'))], input=contents,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10, env=environment,
                            **({'creationflags': subprocess.CREATE_NO_WINDOW} if os.name == 'nt' else {}))
    if result.returncode or len(result.stdout) > 400000:
        raise ValueError('PDF cannot be safely extracted')
    return json.loads(result.stdout)
