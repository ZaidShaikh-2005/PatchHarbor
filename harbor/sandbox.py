"""Run Python unittest snapshots. Never fall back to host execution."""
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import threading
import time
from .policy import check_files, require, redact

class Sandbox:
    def __init__(self,settings,alive=lambda:True):
        self.s=settings
        self.alive=alive
        self.engine=settings['sandbox']
        if self.engine=='auto':
            self.engine='bubblewrap' if sys.platform=='linux' and shutil.which('bwrap') else 'docker'

    def command(self,work,name,pattern):
        s=self.s
        script=Path(__file__).with_name('jail.py').resolve()
        args=['-I','-S','-B','/jail.py',self.engine,str(s['test_seconds']),str(s['test_mb']),pattern]
        if self.engine=='bubblewrap':
            return ['bwrap','--unshare-user','--unshare-pid','--unshare-uts','--unshare-ipc',
                    '--die-with-parent','--new-session','--cap-drop','ALL','--clearenv',
                    '--ro-bind','/usr/lib','/usr/lib','--ro-bind','/usr/bin/python3','/usr/bin/python3',
                    '--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
                    '--ro-bind-try','/usr/lib64','/usr/lib64','--ro-bind',str(work),'/work',
                    '--ro-bind',str(script),'/jail.py','--chdir','/work','--remount-ro','/',
                    '--','/usr/bin/python3',*args]
        require(self.engine=='docker','Unsupported sandbox')
        return ['docker','run','--pull=never','--rm','--name',name,'--network=none','--read-only',
                '--user','65534:65534','--cap-drop=ALL','--security-opt=no-new-privileges',
                '--pids-limit=8','--cpus=1','--memory='+str(s['test_mb'])+'m',
                '--memory-swap='+str(s['test_mb'])+'m','--log-driver=none',
                '--mount',f'type=bind,source={work},target=/work,readonly',
                '--mount',f'type=bind,source={script},target=/jail.py,readonly',
                '--workdir','/work','python:3.12-slim','python',*args]

    def run(self,files,pattern='test*.py'):
        check_files(files)
        require(self.s['allow_tests'] and self.alive(),'Testing disabled or work revoked')
        require(pattern in ('test*.py','test_harbor_regression.py'),'Invalid test suite')
        name='harbor-'+secrets.token_hex(10)
        with tempfile.TemporaryDirectory(prefix='harbor-') as d:
            work=Path(d)/'src'
            work.mkdir(mode=0o755)
            work.chmod(0o755)
            for path,source in files.items():
                target=work/path
                target.parent.mkdir(parents=True,exist_ok=True)
                for parent in target.parents:
                    if parent==work:
                        break
                    parent.chmod(0o755)
                target.write_text(source,encoding='utf8',newline='')
                target.chmod(0o644)
            cmd=self.command(work,name,pattern)
            env={k:v for k,v in os.environ.items() if k in ('PATH','SystemRoot','SYSTEMROOT','HOME','USERPROFILE','LOCALAPPDATA','XDG_RUNTIME_DIR')}
            try:
                p=sp.Popen(cmd,stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.STDOUT,env=env,
                           start_new_session=os.name!='nt')
            except OSError as e:
                raise RuntimeError('Isolation unavailable. Install the selected sandbox.') from e
            data=bytearray()
            def drain():
                while block:=p.stdout.read(4096):
                    if len(data)<65536:
                        data.extend(block)
            reader=threading.Thread(target=drain,daemon=True)
            reader.start()
            end=time.monotonic()+self.s['test_seconds']+3
            try:
                while p.poll() is None:
                    require(len(data)<65536,'Test output limit')
                    require(self.alive(),'Work revoked')
                    require(time.monotonic()<end,'Test time limit')
                    time.sleep(.08)
            finally:
                if p.poll() is None:
                    if os.name!='nt':
                        try:
                            os.killpg(p.pid,signal.SIGKILL)
                        except ProcessLookupError:
                            pass
                    else:
                        p.kill()
                    p.wait(timeout=5)
                    if self.engine=='docker':
                        sp.run(['docker','rm','-f',name],capture_output=True,timeout=10,check=False)
                reader.join(timeout=2)
                p.stdout.close()
            require(len(data)<65536,'Test output limit')
            output=redact(data.decode('utf-8','replace'))
            lines=output.strip().splitlines()
            marks=[x for x in lines if x.startswith('HARBOR_RESULT ')]
            if p.returncode not in (0,1) or len(marks)!=1 or marks[0]!=lines[-1]:
                raise RuntimeError('Sandbox did not complete: '+output[-400:])
            info=json.loads(marks[0][14:])
            require(info['success']==(p.returncode==0) and 0<info['run']<=100000,
                    'No tests or inconsistent result')
            return info|{'log':'\n'.join(lines[:-1])[-4000:],'engine':self.engine}
