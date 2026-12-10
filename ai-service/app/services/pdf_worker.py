"""Isolated parser entry: no application config/provider imports, no file output."""
import json
import os
import sys


def limit_memory():
    if os.name != 'nt':
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (768 * 1024**2, 768 * 1024**2))
        resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
        return None
    import ctypes
    from ctypes import wintypes
    class Basic(ctypes.Structure):
        _fields_ = [('ProcessTime', ctypes.c_longlong), ('JobTime', ctypes.c_longlong), ('Flags', wintypes.DWORD), ('Min', ctypes.c_size_t), ('Max', ctypes.c_size_t), ('Active', wintypes.DWORD), ('Affinity', ctypes.c_size_t), ('Priority', wintypes.DWORD), ('Scheduling', wintypes.DWORD)]
    class IO(ctypes.Structure):
        _fields_ = [(name, ctypes.c_ulonglong) for name in ['ReadOps','WriteOps','OtherOps','ReadBytes','WriteBytes','OtherBytes']]
    class Extended(ctypes.Structure):
        _fields_ = [('Basic', Basic), ('IO', IO), ('ProcessMemory', ctypes.c_size_t), ('JobMemory', ctypes.c_size_t), ('PeakProcessMemory', ctypes.c_size_t), ('PeakJobMemory', ctypes.c_size_t)]
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    job = kernel.CreateJobObjectW(None, None)
    info = Extended()
    info.Basic.Flags = 0x100  # JOB_OBJECT_LIMIT_PROCESS_MEMORY
    info.ProcessMemory = 768 * 1024**2
    if not job or not kernel.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)) or not kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess()):
        raise RuntimeError('Parser resource isolation unavailable')
    return job  # Keep the job handle alive until exit.


if __name__ == '__main__':
    try:
        job_handle = limit_memory()
        import pymupdf
        data = sys.stdin.buffer.read(5242881)
        if len(data) > 5242880 or not data.startswith((b'%PDF-1.', b'%PDF-2.')) or b'%%EOF' not in data[-1024:]:
            raise ValueError('Invalid PDF')
        with pymupdf.open(stream=data, filetype='pdf') as doc:
            if doc.needs_pass or not 1 <= len(doc) <= 15:
                raise ValueError('Unsupported PDF')
            parts = []
            length = 0
            for page in doc:
                part = page.get_text()
                length += len(part) + 1
                if length > 50000:
                    raise ValueError('Text limit')
                parts.append(part)
            text = '\n'.join(parts).strip()
            if len(text) < 50:
                raise ValueError('No usable text; paste text instead')
            print(json.dumps({'pages': len(doc), 'characters': len(text), 'text': text}))
    except Exception:
        sys.exit(2)  # Never emit input, native exception text or private paths.
