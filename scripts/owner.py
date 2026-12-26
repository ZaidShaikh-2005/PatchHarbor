"""Owner-only launcher. Run from the checked-out application, without elevation."""
import os
from pathlib import Path
import sys
import subprocess as sp
import time
import shutil
import socket
import secrets
import hmac
import hashlib
import urllib.request
import json
import webbrowser
import traceback

ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0,str(ROOT))
HOME=Path(os.environ.get('LOCALAPPDATA') or Path.home())/'PatchHarbor'/'owner'
HOME.mkdir(mode=0o700,parents=True,exist_ok=True)
OWNER=(ROOT/'owner.txt').read_text().strip() if (ROOT/'owner.txt').is_file() else ''
PROFILE_FILE=HOME/'connection.txt'
os.environ['HARBOR_PROFILE']=PROFILE_FILE.read_text().strip() if PROFILE_FILE.exists() else 'public'
os.environ['HARBOR_HOME']=str(HOME)
from harbor.store import Store
from harbor.policy import secret_file,require,repo_id
from harbor.launcher import choose,serve
from harbor.provision import provision
from harbor.models import exchange
from harbor.github import GitHub

def docker():
    if not shutil.which('docker'):
        return False
    for args in (['info','--format','{{.OSType}}'],['image','inspect','python:3.12-slim']):
        try:
            r=sp.run(['docker',*args],capture_output=True,timeout=15)
            if r.returncode or (args[0]=='info' and r.stdout.strip()!=b'linux'):
                return False
        except (OSError,sp.TimeoutExpired):
            return False
    return True

def state():
    try:
        key=secret_file(HOME,'dashboard.key')
        nonce=secrets.token_hex(24)
        reply=exchange('http://127.0.0.1:8765/identity?nonce='+nonce,timeout=2)
        expected=hmac.new(key.encode(),('harbor:'+nonce).encode(),hashlib.sha256).hexdigest()
        if not hmac.compare_digest(reply.get('proof',''),expected):
            return None
        return exchange('http://127.0.0.1:8765/api/state',headers={'Authorization':'Bearer '+key},timeout=2,limit=8_000_000)
    except (ValueError,ConnectionError):
        return None

def open_ui():
    # Never automatically present a bearer key to a browser or URL.
    print('Dashboard key for this device. Do not share it.')
    print(secret_file(HOME,'dashboard.key'))
    print('Open http://127.0.0.1:8765 and paste the key there.')
    webbrowser.open('http://127.0.0.1:8765')

def start_process():
    exe=Path(sys.executable).with_name('pythonw.exe')
    return sp.Popen([str(exe if exe.exists() else sys.executable),str(Path(__file__).resolve()),'background'],
             stdin=sp.DEVNULL,stdout=sp.DEVNULL,stderr=sp.DEVNULL,
             creationflags=getattr(sp,'CREATE_NO_WINDOW',0),start_new_session=os.name!='nt')

def main(action):
    db=Store(HOME)
    if action=='background':
        serve(db)
        return
    if action=='setup':
        if state():
            print('Instance already running. Setup left it unchanged.')
            open_ui()
            return
        if not db.settings()['allow_github']:
            owner=OWNER or input('Your public GitHub username: ').strip()
            repo_id(owner+'/profile')
            hw=choose(db,owner)
            print('Detected RAM in GB:',hw['gb'],'CPU threads:',hw['cores'])
        cfg=db.settings()
        user=GitHub(cfg).call('/users/'+cfg['owner'])
        require(user['login'].lower()==cfg['owner'].lower(),'Unexpected account')
        print('GitHub profile verified:',user['login'])
        enabled=docker()
        if not enabled:
            print('Docker Linux engine or trusted python:3.12-slim image unavailable.')
            print('Starting discovery and drafts only. Rerun setup after preparing Docker.')
        db.configure({'allow_tests':enabled,'auto_fix':enabled})
        print('Verifying the pinned llama.cpp runtime and 1.12 GB local Qwen weights.')
        try:
            provision(db)
        except (OSError,ValueError) as e:
            print('Model setup unavailable:',type(e).__name__,'- keeping discovery enabled and auto-fix disabled.')
            db.configure({'allow_inference':False,'auto_fix':False,'provider':'rules'})
        if db.get('control')=='locked':
            print('Emergency latch is set. Reset manually in the dashboard.')
        elif db.get('control')=='stopped':
            db.control('start')
            db.schedule(True)
        action='open'
    if action=='connect':
        require(shutil.which('gh') is not None,'Install GitHub CLI and use its own secure browser sign-in first.')
        username=sp.check_output(['gh','api','--hostname','github.com','--method','GET','/user','--jq','.login'],text=True,timeout=35).strip()
        require(username.lower()==db.settings()['owner'].lower(),'Connected account does not match your workspace owner')
        PROFILE_FILE.write_text('github-cli')
        print('Connected account verified. The next controller start uses the signed-in CLI for GET requests.')
        return
    if action=='open':
        require(db.settings()['owner']!='demo-owner' and db.settings()['allow_github'],'Run setup before opening the live dashboard')
        child=None
        if not state():
            with socket.socket() as sock:
                require(sock.connect_ex(('127.0.0.1',8765))!=0,'Port 8765 is occupied by another instance')
            child=start_process()
        for _ in range(150):
            if state():
                open_ui()
                return
            if child and child.poll() is not None:
                break
            time.sleep(1)
        raise RuntimeError('Controller unavailable. Check '+str(HOME/'startup.log'))
    if action=='status':
        info=state()
        print('Controller:',info['control'] if info else 'offline')
        if info:
            print('Profile:',info['profile'],'Recent jobs:',len(info['jobs']))
        return
    if action in ('pause','start','stop','emergency','reset'):
        db.control(action)
        print('Queue:',db.get('control'))
        return
    if action=='backup':
        dest=HOME/('backup-'+time.strftime('%Y%m%d-%H%M%S')+'.sqlite')
        db.backup(dest)
        print('Private backup:',dest)
        return
    raise ValueError('Unknown command')

if __name__=='__main__':
    try:
        main(sys.argv[1] if len(sys.argv)>1 else 'open')
    except Exception as exc:
        with (HOME/'startup.log').open('a') as log:
            log.write(time.strftime('%Y-%m-%d %H:%M:%S')+' '+type(exc).__name__+' '+str(exc)[:240]+'\n')
        if sys.stderr:
            print('PatchHarbor:',str(exc)[:240],file=sys.stderr)
        sys.exit(1)
