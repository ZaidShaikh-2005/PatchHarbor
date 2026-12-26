from pathlib import Path
import os
import json
import subprocess
import tempfile
import time
import shutil
import unittest
from .test_core import Workspace
from harbor.local import local_issue, load_manifest
from harbor.store import validate, remember, Store, DEFAULTS
from harbor.retrieval import semantic
from harbor.engine import Agent
from harbor.models import Model
from harbor.policy import pack
from harbor.sandbox import Sandbox

class TestExtras(Workspace):
    def test_private_example(self):
        f='examples/limits/issue.json'
        first=local_issue(self.db,f)
        self.assertFalse(local_issue(self.db,f))
        self.db.put('next',time.time()+9999)
        self.agent.step()
        a=self.action()
        self.assertEqual(a['job'],first)
        self.assertTrue(a['payload']['local_only'])
        self.assertEqual(a['payload']['after']['run'],3)
        self.assertIn('return amount > limit',a['payload']['diff'])
        self.assertIn('>=',Path('examples/limits/limits.py').read_text())

    def test_manifest_escapes(self):
        doc=json.loads(Path('examples/limits/issue.json').read_text())
        f=self.root/'issue.json'
        for change in ({'files':['../app.py']},{'ai_permitted':False},{'authorized':False}):
            f.write_text(pack(doc|change))
            with self.assertRaises(ValueError):
                load_manifest(f)
        if os.name!='nt':
            (self.root/'escape.py').symlink_to(Path('examples/limits/limits.py').resolve())
            f.write_text(pack(doc|{'files':['escape.py']}))
            with self.assertRaises(ValueError):
                load_manifest(f)

    def test_configuration_templates(self):
        for p in Path('examples').glob('*.json'):
            validate(json.loads(p.read_text()))

    def test_embedding_ranking(self):
        self.db.configure({'allow_inference':True,'semantic':True})
        with self.db.db(True) as c:
            remember(c,'style','','style note')
            remember(c,'fix','','repair note')
        def local(url,method,body,**kwargs):
            self.assertIn('127.0.0.1',url)
            return {'embeddings':[[0,1] if 'style' in x else [1,0] for x in body['input']]}
        self.assertEqual(semantic(self.db,'bug',transport=local)[0]['k'],'fix')

    def test_docker_constraints(self):
        cmd=Sandbox(DEFAULTS|{'sandbox':'docker'}).command(self.root,'harbor-test','test*.py')
        for flag in ('--network=none','--read-only','--pull=never','--cap-drop=ALL','--pids-limit=8'):
            self.assertIn(flag,cmd)
        self.assertFalse(any('docker.sock' in part for part in cmd))

    def test_git_patch_apply(self):
        self.cycle()
        p=self.action()['payload']
        dest=self.root/'snapshot'
        dest.mkdir()
        for f,src in self.issue['files'].items():
            (dest/f).write_text(src)
        subprocess.run(['git','apply','--check','-'],input=p['patch'].encode(),check=True,cwd=dest)
        subprocess.run(['git','apply','-'],input=p['patch'].encode(),check=True,cwd=dest)
        for f,src in p['changes'].items():
            self.assertEqual((dest/f).read_text(),src)

    def test_model_rejection(self):
        s=self.db.settings()|{'allow_inference':True,'provider':'llama.cpp'}
        def transport(*args,**kwargs):
            return {'choices':[{'message':{'content':'not structured JSON'}}]}
        with self.assertRaises(ValueError):
            Model(self.db,s,transport=transport).chat('review',{})

    def test_recovery_after_process_exit(self):
        import sys
        subprocess.run([sys.executable,'-c',"""from harbor.store import Store
from harbor.fixtures import demo
import sys,os
s=Store(sys.argv[1])
s.queue('fix','crash',demo()[0])
j=s.claim('embedded','local')
s.checkpoint(j,'Before abrupt exit',{'saved':True})
os._exit(0)
""",str(self.db.root)],check=True)
        j=self.db.claim('embedded','local',now=time.time()+60)
        self.assertTrue(j['checkpoint']['saved'])

    def test_agent_without_browser(self):
        self.db.schedule(True)
        self.agent.start()
        self.addCleanup(self.agent.close)
        until=time.time()+14
        while time.time()<until and not self.db.rows("SELECT id FROM actions WHERE kind='contribution'"):
            time.sleep(.1)
        self.assertEqual(self.action()['status'],'pending')

    def test_reviewer_disagreement_blocks_action(self):
        from harbor.solve import rule_candidates
        from unittest.mock import patch
        self.db.configure({'allow_inference':True,'provider':'llama.cpp','retries':0})
        self.db.put('next',time.time()+9999)
        self.db.queue('fix','blocked',self.issue)
        responses=[list(rule_candidates(self.issue))[-1],{'accept':False,'reason':'Needs human review'}]
        with patch.object(Model,'chat',side_effect=responses):
            self.agent.step()
        job=self.db.rows('SELECT * FROM jobs')[0]
        self.assertEqual(job['state'],'failed')
        cp=json.loads(job['checkpoint'])
        self.assertTrue(cp['fixed']['success'])
        self.assertIn('human review',cp['review'])
        self.assertFalse(self.db.rows('SELECT * FROM actions'))

    def test_asset_integrity(self):
        from harbor.provision import safe_download
        fake=self.root/'source'
        fake.write_bytes(b'example')
        with self.assertRaises(ValueError):
            safe_download('unused',self.root/'weights','bad-hash',7,fake)
        self.assertFalse((self.root/'weights').exists())
