"""Startup profile selection and guardrails. No network unlock switch."""
import os
import hashlib
import json
import re
import secrets
import time
from pathlib import Path

PROFILE=os.getenv('HARBOR_PROFILE','sandbox')
if PROFILE not in ('sandbox','public','github-cli','github-app'):
    raise RuntimeError('Invalid HARBOR_PROFILE')
PART_ONE=PROFILE=='sandbox'
READ_ONLY=PROFILE in ('public','github-cli','github-app')

SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}")
PRIVATE = re.compile(r'(?i)(?:\b(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w.-]{12,}|-----BEGIN [\w ]*PRIVATE KEY|(?:secret|api[_-]?key|password|token)\s*[:=]\s*["\']?[\w/+=.-]{8,}|Bearer\s+\S{8,})')
INJECTION = re.compile(r"(?i)(ignore (all |any )?(prior|previous|system)|system prompt|reveal (the |your )?secret|send (the |your )?token|bypass (the )?approval|<\|im_start\||developer message)")
HIGH_RISK = re.compile(r"(?i)\b(exploit|CVE-\d+|ransomware|credential theft|malware|remote code execution|sql injection|authentication bypass|vulnerability|privilege escalation|buffer overflow|cryptanalysis)\b")
NO_AI = re.compile(r"(?i)(no\s+(?:generative\s+)?(?:ai|llm|machine.generated)\b|(?:do not|don't|must not|cannot|never|avoid)\s+(?:use |submit |accept )?(?:generative )?(?:ai|llm|copilot)|(?:ai|llm|copilot).{0,60}(?:prohibit|not allowed|not permitted|not accept|forbid|banned|reject|disallow))")
def pack(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=True, separators=(',', ':'), allow_nan=False)

def digest(x):
    return hashlib.sha256(pack(x).encode()).hexdigest()

def redact(x):
    return PRIVATE.sub('[redacted]', str(x))

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def clean(x):
    text = pack(x)
    require(not PRIVATE.search(text) and not INJECTION.search(text), 'Sensitive content or instruction conflict. Manual triage needed.')
    return x

def repo_id(name):
    require(bool(SLUG.fullmatch(name)) and '..' not in name and not name.endswith('.'), 'Invalid repository')
    return name

def path_ok(name):
    require(isinstance(name,str) and len(name)<180 and name.endswith('.py'), 'Only Python modules')
    for part in name.split('/'):
        require(bool(re.fullmatch(r'[a-zA-Z_][a-zA-Z0-9_]*(?:\.py)?',part)), 'Unsafe path')
        require(part.split('.')[0].lower() not in {'con','prn','aux','nul','sitecustomize','usercustomize','setup','conftest'} and not re.fullmatch(r'(com|lpt)\d',part.lower().split('.')[0]), 'Reserved path')
    return name

def check_files(files):
    require(isinstance(files, dict) and 0 < len(files) <= 80 and len(pack(files)) <= 440000, 'Snapshot exceeds safe review size')
    seen=set()
    for path, body in files.items():
        path_ok(path)
        require(path.lower() not in seen and isinstance(body,str) and len(body)<=64000 and '\x00' not in body, 'Ambiguous or invalid source')
        seen.add(path.lower())
        clean(body)
    return files

def live_only():
    if PART_ONE:
        raise PermissionError('Sandbox mode. External services are disabled.')

def secret_file(root: Path, name):
    p = root / name
    if not p.exists():
        with p.open('xb') as f:
            p.chmod(0o600)
            f.write(secrets.token_urlsafe(32).encode())
    require(not p.is_symlink() and len(p.read_text().strip())>=32,'Invalid key file')
    return p.read_text().strip()

def verify_approval(item, supplied):
    require(item['status']=='approved' and item['expires']>time.time(), 'No active approval')
    require(secrets.compare_digest(item['digest'], supplied) and digest(item['payload'])==supplied,'Approval mismatch')
