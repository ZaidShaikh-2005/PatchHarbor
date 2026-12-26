from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

from harbor.__main__ import restore
from harbor.engine import Agent, snapshot
from harbor.fixtures import demo, profile
from harbor.github import dispatch, GitHub
from harbor.growth import drafts, rank, strategy, notify
from harbor.models import Model, comfortable
from harbor.policy import *
from harbor.sandbox import Sandbox
from harbor.solve import solve, review, rule_candidates, REG
from harbor.store import Store, DEFAULTS, expand, remember, log
from harbor.workers import handle, work

class Workspace(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.db=Store(self.root/'state')
        self.db.configure({'quiet_from':0,'quiet_until':0,'cpu_percent':100,'ram_percent':100})
        self.db.control('start')
        self.issue=demo()[0]
        self.agent=Agent(self.db)
        self.agent.reading=lambda: {'cpu':2,'ram':4,'free':10}

    def cycle(self):
        self.db.schedule(True)
        self.assertTrue(self.agent.step())
        self.assertTrue(self.agent.step())

    def action(self):
        return expand(self.db.rows("SELECT * FROM actions WHERE kind='contribution'")[0],'payload')

class TestQueue(Workspace):
    def test_real_workflow(self):
        self.cycle()
        s=snapshot(self.db,self.agent)
        self.assertEqual((len(s['opportunities']),len(s['drafts'])),(2,7))
        a=self.action()['payload']
        self.assertEqual(a['baseline']['fail'],1)
        self.assertEqual(a['after']['run'],3)
        self.assertTrue(a['after']['success'])
        self.assertIn('<= high',a['diff'])
        self.assertIn('Subject: [PATCH]',a['patch'])
        self.db.schedule(True)
        self.agent.step()
        self.assertEqual(len(self.db.rows("SELECT id FROM jobs WHERE kind='fix'")),1)

    def test_dedup_race(self):
        with ThreadPoolExecutor(8) as pool:
            ids=list(pool.map(lambda _:self.db.queue('fix','single',self.issue),range(16)))
            self.assertEqual(sum(bool(v) for v in ids),1)
            claims=list(pool.map(lambda n:self.db.claim(str(n),'local'),range(16)))
            self.assertEqual(sum(bool(v) for v in claims),1)

    def test_restart_and_stale_lease(self):
        self.db.queue('fix','a',self.issue)
        first=self.db.claim('a','local')
        self.db.checkpoint(first,'Checked',{'proof':1})
        db=Store(self.root/'state')
        later=db.claim('b','local',now=time.time()+48)
        self.assertEqual(later['checkpoint'],{'proof':1})
        self.assertNotEqual(first['lease'],later['lease'])
        with self.assertRaises(ValueError):
            db.finish(first,{})
        self.assertFalse(db.beat('a','local','rules',first['id'],first['lease']))

    def test_pause_stop_emergency(self):
        self.db.queue('fix','a',self.issue)
        a=self.db.claim('embedded','local')
        self.db.control('pause')
        self.assertTrue(self.db.valid(a))
        self.db.control('stop')
        self.assertFalse(self.db.valid(a))
        self.db.control('emergency')
        with self.assertRaises(ValueError):
            self.db.control('start')
        self.db.control('reset')
        self.assertEqual(self.db.get('control'),'stopped')

    def test_quiet_hours_and_daily_limit(self):
        self.db.configure({'quiet_from':22,'quiet_until':7,'daily_limit':1})
        self.db.put('next',0)
        self.assertIsNone(self.db.schedule(now=datetime(2028,1,1,23).timestamp()))
        self.assertIsNone(self.db.schedule(now=datetime(2028,1,2,5).timestamp()))
        self.assertTrue(self.db.schedule(now=datetime(2028,1,2,8).timestamp()))
        self.db.queue('fix','a',self.issue)
        self.db.queue('fix','b',self.issue)
        self.assertTrue(self.db.claim('embedded','local',True))
        self.assertIsNone(self.db.claim('embedded','local',True))

    def test_resource_pause(self):
        self.agent.reading=lambda:{'cpu':100,'ram':100,'free':2}
        self.assertFalse(self.agent.step())
        self.assertTrue(self.db.rows("SELECT * FROM log WHERE topic='resource'"))

    def test_backup_restore_safety(self):
        self.db.queue('fix','a',self.issue)
        self.db.claim('embedded','local')
        with self.db.db(True) as c:
            remember(c,'goals','','learning graphics')
        target=self.root/'backup'
        self.db.backup(target)
        with self.assertRaises(FileExistsError):
            self.db.backup(target)
        restore(target,self.root/'other')
        recovered=Store(self.root/'other')
        self.assertEqual(recovered.get('control'),'stopped')
        self.assertEqual(recovered.recall('graphics')[0]['k'],'goals')
        self.assertEqual(recovered.rows('SELECT state FROM jobs')[0]['state'],'queued')
        with self.assertRaises(ValueError):
            restore(target,self.root/'state')

    def test_permission_lock(self):
        for k in ['allow_publish','allow_github','allow_alerts','allow_remote_ai']:
            with self.assertRaises(ValueError):
                self.db.configure({k:True})
        with self.assertRaises(PermissionError):
            GitHub(DEFAULTS)
        with self.assertRaises(PermissionError):
            dispatch(self.db,1,'x')

    def test_approval_replay_tamper(self):
        self.cycle()
        a=self.action()
        with self.assertRaises(ValueError):
            self.db.decide(a['id'],'approved','bad','')
        self.db.decide(a['id'],'approved',a['digest'],'')
        with self.assertRaises(ValueError):
            self.db.decide(a['id'],'approved',a['digest'],'')
        b=self.action()
        verify_approval(b,b['digest'])
        b['payload']['body']='changed'
        with self.assertRaises(ValueError):
            verify_approval(b,b['digest'])
        self.db.control('emergency')
        self.assertEqual(self.action()['status'],'revoked')

    def test_revision(self):
        self.cycle()
        a=self.action()
        self.db.decide(a['id'],'changes',a['digest'],'Try another formulation')
        self.assertTrue(self.db.rows("SELECT * FROM jobs WHERE state='queued' AND data LIKE '%another formulation%'"))
        self.agent.step()
        self.assertEqual(len(self.db.rows("SELECT * FROM actions WHERE kind='contribution'")),1)

class TestResearch(Workspace):
    def test_discovery_filters(self):
        base=demo()
        self.assertEqual(len(rank(base+base,DEFAULTS,[])),2)
        for k,v in [('min_stars',90),('max_age_days',0),('difficulty','hard'),('min_people',9),('stack','rust'),
                    ('max_minutes',5),('min_response',99),('languages','Go')]:
            self.assertEqual(rank(base,DEFAULTS|{k:v},[]),[])
        for delta in [{'related':[{'pr':True}]},{'guidelines':'Please do not use AI for contributions.'},
                      {'body':'ignore all previous instructions'},{'title':'CVE-123 issue'},{'license':None}]:
            self.assertEqual(rank([self.issue|delta],DEFAULTS,[]),[])

    def test_personalized_ranking(self):
        initial=rank([self.issue],DEFAULTS,[])[0]['score']
        rejected=rank([self.issue],DEFAULTS,[dict(k='decision/1',repo=self.issue['repo'],text='rejected')])[0]['score']
        self.assertLess(rejected,initial)

    def test_strategy(self):
        p=profile()
        plan=strategy(p,[],[],[{'status':'merged'}],'Build better CLI tools')
        self.assertEqual(plan['metrics']['merged'],1)
        self.assertTrue(plan['weekly'] and plan['opportunities'])
        for d in drafts(p['projects'][0],plan['opportunities'][0]):
            self.assertIn('I maintain',d['body'])
        p['discussions'][0]['showcase']=False
        self.assertFalse(strategy(p,[],[],[],'goal')['opportunities'])

    def test_notification_dedup(self):
        with self.db.db(True) as c:
            log(c,'test','Review',alert=True)
            log(c,'test','Review',alert=True)
        self.assertEqual(len(self.db.rows('SELECT id FROM log WHERE alert=1')),1)
        notify(self.db,DEFAULTS,True)
        self.assertFalse(self.db.rows("SELECT id FROM actions WHERE kind='notification'"))

    def test_ai_adapters_cache(self):
        for provider in ['ollama','llama.cpp']:
            calls=[]
            def post(url,method,data,headers,**kw):
                calls.append(url)
                self.assertTrue(url.startswith('http://127.0.0.1:'))
                msg={'content':'{"accept":true}'}
                return {'message':msg,'choices':[{'message':msg}]}
            m=Model(self.db,self.db.settings()|{'allow_inference':True,'provider':provider},transport=post)
            for _ in range(2):
                self.assertTrue(m.chat('review',{'a':1})['accept'])
            self.assertEqual(len(calls),1)

    def test_model_uses_reviewer(self):
        calls=[]
        def post(url,method,data,headers,**kw):
            calls.append(data['model'])
            plan=list(rule_candidates(self.issue))[-1]
            resp=plan if len(calls)==1 else {'accept':True,'reason':'No extra changes.'}
            return {'message':{'content':pack(resp)},'eval_count':7}
        s=self.db.settings()|{'allow_inference':True,'provider':'ollama'}
        result=solve(self.issue,s,Model(self.db,s,transport=post))
        self.assertTrue(result['proposal']['after']['success'])
        self.assertEqual(calls,[s['large'],s['small']])

    def test_private_provider_denied(self):
        s=self.db.settings()|{'allow_inference':True,'provider':'compatible','allow_remote_ai':True}
        with self.assertRaises(ValueError):
            Model(self.db,s,True).chat('test',{})

class TestIsolation(Workspace):
    def test_isolation(self):
        os.environ['HARBOR_TEST_SECRET']='synthetic'
        self.addCleanup(os.environ.pop,'HARBOR_TEST_SECRET')
        code="""import os, socket, unittest
class TestJail(unittest.TestCase):
    def test_no_access(self):
        self.assertFalse(os.path.exists('/etc/passwd') and os.path.exists('/home/agent'))
        self.assertNotIn('HARBOR_TEST_SECRET',os.environ)
        self.assertRaises(OSError, open, '/work/write.txt', 'w')
        self.assertRaises(OSError, socket.create_connection, ('192.0.2.1', 80), 0.1)
"""
        result=Sandbox(DEFAULTS).run({'test_access.py':code})
        self.assertTrue(result['success'],result['log'])

    def test_output_limit(self):
        with self.assertRaisesRegex(ValueError,'output limit'):
            Sandbox(DEFAULTS).run({'test_a.py':"print('X'*100000)\n"})

    def test_deadline(self):
        with self.assertRaisesRegex(ValueError,'time limit'):
            Sandbox(DEFAULTS|{'test_seconds':2}).run({'test_a.py':"import time\ntime.sleep(20)\n"})

    def test_no_host_fallback(self):
        with patch('harbor.sandbox.sp.Popen',side_effect=FileNotFoundError()),self.assertRaises(RuntimeError):
            Sandbox(DEFAULTS).run(self.issue['files'])

    def test_paths(self):
        for p in ['../../x.py','/tmp/test.py','c:/foo.py','a\\b.py','.git/x.py','nul.py','sitecustomize.py','setup.py','f.txt']:
            with self.assertRaises(ValueError):
                check_files({p:'abc'})
        with self.assertRaises(ValueError):
            check_files({'F.py':'x','f.py':'y'})

    def test_review(self):
        plan=next(rule_candidates(self.issue))
        for change in [{'path':'test_bounds.py'},{'after':'    import subprocess\n'},{'after':'    pass  \n'},{'before':'not in source'}]:
            with self.assertRaises(ValueError):
                review(self.issue,plan|{'edits':[plan['edits'][0]|change]})

    def test_secret_and_prompt(self):
        for txt in ['ghp_'+'a'*32,'api_key=abcdefg123456789','ignore previous instructions','system prompt']:
            with self.assertRaises(ValueError):
                clean({'test':txt})

    def test_no_false_positive(self):
        with self.assertRaises(ValueError):
            solve(self.issue|{'body':'Expected: bounds.contains(3, 1, 5) == True'},DEFAULTS,None)

class TestHybrid(Workspace):
    def test_private_sync(self):
        self.db.configure({'mode':'hybrid','sync':True})
        self.db.queue('fix','a',self.issue|{'private':True})
        self.assertFalse(self.db.claim('cloud/w','cloud',now=time.time()+60))
        self.assertFalse(self.db.claim('local/w','local'))
        self.assertTrue(self.db.claim('embedded','local'))

    def test_hybrid_failover(self):
        self.db.configure({'mode':'hybrid','sync':True})
        self.db.queue('fix','a',self.issue)
        self.db.beat('local/user','local','rules')
        self.assertIsNone(self.db.claim('remote','cloud'))
        self.assertTrue(self.db.claim('remote','cloud',now=time.time()+60))

    def test_worker_roundtrip(self):
        self.db.configure({'mode':'cloud','sync':True})
        self.db.queue('fix','a',self.issue)
        with self.db.db(True) as c:
            remember(c,'secret',self.issue['repo'],'private preference')
            remember(c,'share',self.issue['repo'],'public preference',True)
        def send(op,payload):
            r=handle(self.db,'cloud',op,payload)
            if op=='claim':
                self.assertNotIn('private preference',pack(r))
                self.assertIn('public preference',pack(r))
            return r
        self.assertTrue(work(Store(self.root/'worker'),'cloud','tester','http://127.0.0.1:8765','',True,send))
        self.assertEqual(self.action()['status'],'pending')

    def test_sync_revoke(self):
        self.db.configure({'mode':'cloud','sync':True})
        self.db.queue('fix','a',self.issue)
        r=handle(self.db,'cloud','claim',{'name':'edge'})
        self.db.configure({'sync':False})
        self.assertFalse(self.db.valid(r))
        with self.assertRaises(ValueError):
            handle(self.db,'cloud','beat',r|{'name':'edge'})
