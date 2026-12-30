import base64
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.parse import urlparse
from fastapi.testclient import TestClient
from harbor.web import create_app
from harbor.store import Store, DEFAULTS, log, setval, add_action
from harbor.policy import secret_file, digest, pack
from harbor.github import GitHub, dispatch
from harbor.engine import Agent
from harbor.fixtures import demo
from .test_core import Workspace

class TestApi(Workspace):
    def setUp(self):
        super().setUp()
        self.c=TestClient(create_app(self.db,background=False),base_url='http://127.0.0.1')
        self.addCleanup(self.c.close)
        self.auth={'Authorization':'Bearer '+secret_file(self.db.root,'dashboard.key')}

    def test_auth_and_boundaries(self):
        self.assertEqual(self.c.get('/api/state').status_code,401)
        self.assertEqual(self.c.get('/api/state',headers=self.auth).status_code,200)
        self.assertEqual(self.c.get('/api/state',headers=self.auth|{'Host':'other.test'}).status_code,403)
        self.assertEqual(self.c.post('/api/control',json={'command':'stop'},headers=self.auth|{'Origin':'https://example.invalid'}).status_code,403)
        self.assertEqual(self.c.post('/api/control',content='abc',headers=self.auth).status_code,415)
        self.assertEqual(self.c.post('/api/control',json={'value':'x'*100000},headers=self.auth).status_code,413)
        self.assertIn("frame-ancestors 'none'",self.c.get('/').headers['content-security-policy'])
        self.assertEqual(self.c.get('/app.js').status_code,200)
        self.assertEqual(self.c.get('/style.css').status_code,200)
        for path in ('/world.js','/world.css','/fonts/rajdhani.ttf','/fonts/pressstart2p.ttf'):
            self.assertEqual(self.c.get(path).status_code,200)
        self.assertEqual(self.c.get('/fonts/dashboard.key').status_code,401)

    def test_worker_key_separation(self):
        auth={'Authorization':'Bearer '+secret_file(self.db.root,'cloud.key')}
        self.assertEqual(self.c.get('/api/state',headers=auth).status_code,401)
        self.assertEqual(self.c.post('/worker/local/claim',json={'name':'node'},headers=auth).status_code,401)
        self.db.configure({'mode':'cloud','sync':True})
        self.db.queue('fix','a',self.issue)
        task=self.c.post('/worker/cloud/claim',json={'name':'node'},headers=auth).json()
        self.assertTrue(task['lease'])
        self.assertNotIn('goal',task['options'])
        self.assertNotIn(task['lease'],self.c.get('/api/export',headers=self.auth).text)

    def test_seal(self):
        for path,data in [('settings',{'allow_publish':True}),('dispatch',{'id':1,'digest':'abc'}),('settings',{'mode':'bad'}),('settings',{'daily_limit':-1})]:
            self.assertEqual(self.c.post('/api/'+path,json=data,headers=self.auth).status_code,400)

    def test_draft_memory_and_approval(self):
        self.cycle()
        def post(path,data):
            return self.c.post('/api/'+path,json=data,headers=self.auth)
        s=self.c.get('/api/state',headers=self.auth).json()
        a=s['actions'][0]
        self.assertEqual(post('decide',{'id':a['id'],'digest':a['digest'],'status':'rejected'}).status_code,200)
        self.assertEqual(post('draft',{'digest':s['drafts'][1]['title']}).status_code,200)
        self.assertEqual(post('memory',{'k':'style','text':'Prefer short methods'}).status_code,200)
        self.assertEqual(self.c.get('/api/memory?q=methods',headers=self.auth).json()[0]['k'],'style')
        self.assertEqual(post('memory',{'k':'style','delete':True}).status_code,400)
        self.assertEqual(post('memory',{'k':'style','delete':True,'confirm':'style'}).status_code,200)
        self.assertFalse(self.c.get('/api/memory?q=methods',headers=self.auth).json())

class TestGithub(Workspace):
    def fake(self,path,method,data):
        p=urlparse(path).path
        now=datetime.now(timezone.utc).isoformat()
        source=self.issue['files']
        repo={'full_name':self.issue['repo'],'private':False,'disabled':False,'archived':False,'fork':False,
              'created_at':now,'pushed_at':now,'stargazers_count':120,'language':'Python','topics':['cli'],
              'license':{'spdx_id':'MIT'},'default_branch':'main'}
        if p=='/search/repositories':
            return {'items':[repo]}
        if p=='/search/issues':
            return {'total_count':0,'items':[] if 'repo%3A' in path else [{'repository_url':'https://api.github.com/repos/workshop/page-tools','number':17}]}
        if p.endswith('page-tools'):
            return repo
        if p.endswith('/issues/17'):
            return {'comments':1,'title':self.issue['title'],'body':self.issue['body'],'assignees':[],
                    'locked':False,'state':'open','labels':[{'name':'bug'},{'name':'good first issue'}]}
        if p.endswith('/comments'):
            return [{'body':'Please add a test','author_association':'OWNER'}]
        if p.endswith('/commits/main'):
            return {'sha':self.issue['sha']}
        if '/contents/' in p:
            name=p.split('/contents/')[-1]
            text=source.get(name,'Include a test.' if name=='CONTRIBUTING.md' else '')
            if not text:
                raise ValueError('Remote HTTP 404')
            return {'type':'file','encoding':'base64','size':len(text),'content':base64.b64encode(text.encode()).decode()}
        if p.endswith('/contributors'):
            return [{'login':'owner'}]
        if '/git/trees/' in p:
            return {'truncated':False,'tree':[dict(mode='100644',path=k,size=len(v)) for k,v in source.items()]}
        if p.endswith('/pulls/1'):
            return {'merged':True,'state':'closed'}
        if p.endswith('/reviews'):
            return []
        if p.startswith('/users/'):
            return [] if p.endswith('/repos') else {'followers':10,'bio':'CLI tools'}
        raise AssertionError(path)

    def test_search_snapshot_feedback(self):
        gh=GitHub(DEFAULTS,transport=self.fake)
        self.assertEqual(len(gh.repositories()),1)
        issues=gh.discover()
        self.assertEqual(len(issues),1)
        self.assertTrue(issues[0]['guidelines_checked'])
        self.assertEqual(gh.snapshot(issues[0])['files'],self.issue['files'])
        self.assertEqual(gh.profile()['followers'],10)
        self.assertEqual(gh.monitor(self.issue['repo'],1)['status'],'merged')
        with self.assertRaises(ValueError):
            gh.call('/repos/test/issues','POST',{})

    def test_end_to_end_apps(self):
        self.db.schedule(True)
        agent=Agent(self.db,scan_source=GitHub(DEFAULTS,transport=self.fake))
        agent.step()
        agent.step()
        self.assertEqual(self.action()['payload']['number'],17)

    def test_simulated_publish_once(self):
        self.cycle()
        a=self.action()
        self.db.decide(a['id'],'approved',a['digest'],'')
        s=self.db.settings()|{'allow_github':True,'allow_publish':True}
        # Isolated mock writer. The build seal is still enforced on live transports.
        self.db.put('settings',s)
        calls=[]
        def writer(path,method,data):
            if method=='GET':
                if path=='/repos/'+a['payload']['fork']:
                    return {'fork':True,'parent':{'full_name':self.issue['repo']},'private':False}
                if '/commits/' in path:
                    return {'sha':self.issue['sha'],'commit':{'tree':{'sha':'abc'}}}
                return self.fake(path,method,data)
            calls.append((path,data))
            return {'sha':'abc','number':19}
        gh=GitHub(s,True,writer)
        dispatch(self.db,a['id'],a['digest'],writer=gh)
        self.assertEqual(len(calls),4)
        self.assertTrue(calls[-1][1]['draft'])
        self.assertEqual(self.action()['status'],'sent')
        with self.assertRaises(ValueError):
            dispatch(self.db,a['id'],a['digest'],writer=gh)
        self.assertEqual(len(calls),4)

    def test_notification_uncertain(self):
        self.db.put('settings',self.db.settings()|{'allow_alerts':True})
        p={'title':'test','body':'local notification'}
        with self.db.db(True) as c:
            add_action(c,'notification',p)
        self.db.decide(1,'approved',digest(p),'')
        def fail(_):
            raise ConnectionError('Uncertain')
        with self.assertRaises(ConnectionError):
            dispatch(self.db,1,digest(p),notifier=fail)
        with self.assertRaises(ValueError):
            dispatch(self.db,1,digest(p),notifier=fail)
        self.assertEqual(self.db.rows('SELECT status FROM actions')[0]['status'],'uncertain')

class TestUi(Workspace):
    @unittest.skipUnless(shutil.which('node'),'Needs Node 20+')
    def test_js_with_http(self):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        self.db.control('stop')
        process=subprocess.Popen([sys.executable,'-m','harbor','--home',str(self.db.root),'--port',str(port),'serve'])
        try:
            for _ in range(100):
                if (self.db.root/'dashboard.key').exists():
                    break
                time.sleep(.06)
            result=subprocess.run(['node','tests/ui.cjs',str(port),str(self.db.root/'dashboard.key')],
                                  timeout=22,capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertIn('8 views',result.stdout)
        finally:
            process.terminate()
            process.wait(timeout=10)

class TestControllerIdentity(Workspace):
    def test_identity(self):
        import hmac,hashlib
        with TestClient(create_app(self.db,background=False),base_url='http://127.0.0.1') as c:
            self.assertEqual(c.get('/identity?nonce=short').status_code,400)
            nonce='a'*48
            actual=c.get('/identity?nonce='+nonce).json()['proof']
            expected=hmac.new(secret_file(self.db.root,'dashboard.key').encode(),('harbor:'+nonce).encode(),hashlib.sha256).hexdigest()
            self.assertEqual(actual,expected)
