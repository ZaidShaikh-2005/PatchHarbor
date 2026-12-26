"""Run a persistent read-only instance with an optional managed loopback model."""
from contextlib import contextmanager
from pathlib import Path
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from .policy import PROFILE, PART_ONE, require
from .store import Store, log
from .models import hardware, exchange

def choose(db,owner):
    hw=hardware(db.root)
    profile=8 if hw['gb']<14 else 16 if hw['gb']<29 else 32 if hw['gb']<55 else 64
    opts=json.loads((Path(__file__).resolve().parents[1]/'examples'/f'{profile}gb.json').read_text())
    opts.update(owner=owner,allow_github=True,allow_tests=True,auto_fix=True,daily_limit=2,
                guidelines=False,skills='Python, testing, CLI, Django, electronics, ESP32',
                goal='Improve open-source developer tools and share working technical examples',
                browser=False,desktop=os.name=='nt',sync=False,mode='local')
    db.configure(opts)
    return hw

def server_ready(model):
    try:
        data=exchange('http://127.0.0.1:8080/v1/models',timeout=2)
        return any(x.get('id')==model for x in data['data'])
    except (KeyError,ValueError,ConnectionError):
        return False

@contextmanager
def model_process(db):
    spec=db.get('managed_model')
    cfg=db.settings()
    if not spec or cfg['provider']!='llama.cpp' or not cfg['allow_inference']:
        yield
        return
    # Executable location comes only from the installed runtime, never via the dashboard.
    from .provision import runtime_paths, validated_assets
    files=runtime_paths(db.root)
    require(validated_assets(db.root), 'Runtime integrity check failed. Repeat setup.')
    model=spec['model']
    with socket.socket() as sock:
        require(sock.connect_ex(('127.0.0.1',8080))!=0,'Port 8080 is already in use. Check the local model server.')
    proc=None
    with (db.root/'inference.log').open('w') as logfile:
        try:
            args=[str(files['exe']), '--model',str(files['model']),'--alias',model,'--parallel','1',
                  '--ctx-size',str(cfg['context']),'--threads',str(min(6,max(1,(os.cpu_count() or 4)//2))),
                  '--host','127.0.0.1','--port','8080','--no-webui']
            proc=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=logfile,stderr=logfile,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),
                env={k:v for k,v in os.environ.items() if k.upper() in ('PATH','SYSTEMROOT','TEMP','TMP','WINDIR','HOME','USERPROFILE')})
            for _ in range(180):
                require(proc.poll() is None,'Local model failed to start. See inference.log.')
                if server_ready(model):
                    break
                time.sleep(.5)
            else:
                raise RuntimeError('Local model readiness deadline exceeded')
            require(proc.poll() is None,'Model process exited')
            yield
        finally:
            if proc and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(8)
                except subprocess.TimeoutExpired:
                    proc.kill()

def serve(db,role='local',port=8765):
    import uvicorn
    from .web import create_app
    with model_process(db):
        app=create_app(db,role)
        if sys.stdout:
            print(f'http://127.0.0.1:{port} · dashboard key is available through the local key command')
        uvicorn.run(app,host='127.0.0.1',port=port,access_log=False,log_config=None,proxy_headers=False)
