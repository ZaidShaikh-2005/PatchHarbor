"""Controlled multi-process tests. All sockets bind to 127.0.0.1."""
from pathlib import Path
from contextlib import contextmanager
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from harbor.store import Store
from harbor.fixtures import demo

def wait_until(test,timeout=28):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if test():
            return
        time.sleep(.15)
    raise AssertionError('Timed out waiting for local process')

@contextmanager
def host(db,role):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    p=subprocess.Popen([sys.executable,'-m','harbor','--home',str(db.root),'--role',role,'--port',str(port),'serve'],
      stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,start_new_session=os.name!='nt')
    try:
        def ready():
            if p.poll() is not None:
                raise AssertionError('Server crashed')
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/',timeout=1) as r:
                    return r.status==200
            except OSError:
                return False
        wait_until(ready)
        yield port
    finally:
        p.terminate()
        p.wait(timeout=15)

class TestProcess(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)
        self.db=Store(self.path/'controller')
        self.db.configure({'quiet_from':0,'quiet_until':0,'prefer_seconds':5})
        self.db.put('next',time.time()+5000)
        self.db.control('start')

    def remote(self,port,role):
        return subprocess.run([sys.executable,'-m','harbor','--home',str(self.path/role),
            '--port',str(port),'--role',role,'--name','trial','--key-file',str(self.db.root/(role+'.key')),
            '--once','worker'],timeout=45,check=True)

    def test_background_without_client_and_restart(self):
        with host(self.db,'local') as port:
            req=urllib.request.Request(f'http://127.0.0.1:{port}/api/state',headers={
                'Authorization':'Bearer '+(self.db.root/'dashboard.key').read_text()})
            with urllib.request.urlopen(req) as r:
                self.assertEqual(json.load(r)['control'],'running')
            # The HTTP client has disconnected. The detached server still consumes work.
            self.db.queue('fix','no-browser',demo()[0])
            wait_until(lambda: self.db.rows("SELECT id FROM jobs WHERE state='done'"))
        self.db.queue('fix','after-restart',demo()[0]|{'number':43})
        with host(self.db,'local'):
            wait_until(lambda:len(self.db.rows("SELECT id FROM jobs WHERE state='done'"))==2)
            self.assertEqual(len(self.db.rows('SELECT * FROM actions')),2)

    def test_cloud_http_and_hybrid_failover(self):
        self.db.configure({'mode':'cloud','sync':True})
        self.db.queue('fix','cloud',demo()[0])
        with host(self.db,'manager') as port:
            self.remote(port,'cloud')
            self.db.configure({'mode':'hybrid'})
            self.db.queue('fix','local',demo()[0]|{'number':22})
            self.remote(port,'local')
            self.db.queue('fix','takeover',demo()[0]|{'number':23})
            self.remote(port,'cloud')
            self.assertEqual(self.db.rows("SELECT state FROM jobs WHERE dedup='takeover'")[0]['state'],'queued')
            time.sleep(5.3)
            self.remote(port,'cloud')
            rows=self.db.rows('SELECT state,worker FROM jobs ORDER BY id')
            self.assertEqual([j['worker'] for j in rows],['cloud/trial','local/trial','cloud/trial'])
            self.assertTrue(all(j['state']=='done' for j in rows))

    def test_live_profile_read_only(self):
        env=dict(os.environ,HARBOR_PROFILE='public')
        subprocess.run([sys.executable,'-c',"""from harbor.store import Store
from harbor.github import GitHub,dispatch
from harbor.policy import PART_ONE
import sys
assert not PART_ONE
db=Store(sys.argv[1])
db.configure({'owner':'owner','allow_github':True})
for key in ('allow_publish','allow_remote_ai','allow_alerts'):
 try:db.configure({key:True})
 except ValueError:continue
 raise AssertionError('Permission escalation')
for f in (lambda:GitHub(db.settings(),True),lambda:dispatch(db,1,'a'),lambda:Store(sys.argv[2])):
 try:f()
 except ValueError:continue
 raise AssertionError('Mode separation failed')
""",str(self.path/'live'),str(self.db.root)],env=env,check=True)
