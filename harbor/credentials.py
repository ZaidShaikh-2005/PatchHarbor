"""Read a credential from the process secret store or an OS-protected file."""
import os
from pathlib import Path
from .policy import live_only, require

def protected_bytes(path):
    live_only()
    p=Path(path)
    require(p.is_file() and not p.is_symlink() and p.stat().st_size<65536,'Credential file unavailable')
    if os.name!='nt':
        require(p.stat().st_uid==os.getuid() and p.stat().st_mode & 0o077==0,'Use an owner-only credential file')
        return p.read_bytes()
    require(p.suffix=='.dpapi','Use a current-user DPAPI credential')
    import ctypes as ct
    from ctypes import wintypes as wt
    class Blob(ct.Structure):
        _fields_=[('size',wt.DWORD),('ptr',ct.c_void_p)]
    encrypted=p.read_bytes()
    buf=ct.create_string_buffer(encrypted)
    data=Blob(len(encrypted),ct.cast(buf,ct.c_void_p))
    plain=Blob()
    ok=ct.windll.crypt32.CryptUnprotectData(ct.byref(data),None,None,None,None,1,ct.byref(plain))
    require(ok,'Credential decryption failed under this account')
    try:
        return ct.string_at(plain.ptr,plain.size)
    finally:
        ct.memset(plain.ptr,0,plain.size)
        ct.windll.kernel32.LocalFree(ct.c_void_p(plain.ptr))

def read(name):
    live_only()
    path=os.getenv(name+'_FILE')
    return protected_bytes(path).decode().strip() if path else os.environ[name]
