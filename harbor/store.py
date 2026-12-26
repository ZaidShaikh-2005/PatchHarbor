"""SQLite is the sole writer of task state. A lease token fences stale workers."""
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from datetime import datetime, timezone
from .policy import clean, digest, pack, redact, require, repo_id, verify_approval, PART_ONE, READ_ONLY, PROFILE

DEFAULTS = {
    'mode':'local', 'sync':False, 'provider':'rules', 'small':'qwen2.5-coder:1.5b',
    'large':'qwen2.5-coder:7b', 'skills':'Python, testing, CLI', 'languages':'Python',
    'style':'Small focused changes. Preserve public APIs.', 'goal':'Improve reliability in developer tools',
    'interval_minutes':1440,'quiet_from':23,'quiet_until':7,'daily_limit':4,
    'min_stars':0, 'max_stars':10000000, 'min_people':1, 'max_minutes':120,
    'max_age_days':90,'min_response':0, 'difficulty':'any', 'stack':'', 'guidelines':True,
    'ram_percent':90,'cpu_percent':95,'test_seconds':12,'test_mb':384, 'context':8192,
    'max_tokens':1800,'allow_tests':True, 'allow_inference':False, 'allow_github':False,
    'allow_publish':False,'allow_alerts':False,'allow_remote_ai':False,'auto_fix':True,
    'semantic':False,'embedding':'nomic-embed-text','browser':False, 'desktop':False,'email':False, 'telegram':False, 'owner':'demo-owner',
    'milestone':10,'retries':2, 'sandbox':'auto', 'prefer_seconds':45
}
RANGE={'interval_minutes':(1,43200),'quiet_from':(0,23),'quiet_until':(0,23),
       'daily_limit':(1,10000),'max_age_days':(1,3650),'min_response':(0,100),
       'ram_percent':(10,100),'cpu_percent':(10,100),'test_seconds':(2,120),
       'test_mb':(96,4096),'context':(2048,65536),'max_tokens':(256,8192),
       'retries':(0,5),'milestone':(1,1000000),'prefer_seconds':(5,3600)}
CHOICES={'mode':['local','cloud','hybrid'],'provider':['rules','ollama','llama.cpp','compatible'],
         'difficulty':['any','easy','medium','hard'],'sandbox':['auto','docker','bubblewrap']}
BLOCKED={'allow_github','allow_publish','allow_alerts','allow_remote_ai'}
def validate(patch):
    for k,v in patch.items():
        require(k in DEFAULTS and type(v) is type(DEFAULTS[k]),'Invalid setting')
        if k in CHOICES:
            require(v in CHOICES[k], 'Unknown option')
        if isinstance(v,str):
            require(len(v)<501 and not any(ord(c)<32 for c in v),'Invalid text')
            clean(v)
        if type(v) is int:
            lo,hi=RANGE.get(k,(0,100000000))
            require(lo<=v<=hi, f'{k} must be between {lo} and {hi}')
        if k in ('small','large','embedding'):
            require(re.fullmatch(r'[a-zA-Z0-9_./:-]{1,120}',v) and 'cloud' not in v.lower(),'Invalid local model')
        if k=='owner':
            repo_id(v+'/repo')
        require(not (k in BLOCKED and v and (PART_ONE or k!='allow_github')),'This release permits GitHub reads only')

SCHEMA="""
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, dedup TEXT UNIQUE, kind TEXT, repo TEXT,
 private INTEGER, state TEXT, created REAL, updated REAL, wake REAL, stage TEXT, data TEXT, checkpoint TEXT,
 lease TEXT, until REAL, worker TEXT, attempts INTEGER, result TEXT, error TEXT, day TEXT);
CREATE INDEX IF NOT EXISTS job_state ON jobs(state,wake);
CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY, kind TEXT, digest TEXT UNIQUE, payload TEXT,
 status TEXT, note TEXT, created REAL, expires REAL, job INTEGER, receipt TEXT);
CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, ts REAL, topic TEXT, text TEXT, job INTEGER, alert INTEGER);
CREATE TABLE IF NOT EXISTS memory(k TEXT PRIMARY KEY, repo TEXT, text TEXT, updated REAL, share INTEGER);
CREATE TABLE IF NOT EXISTS workers(id TEXT PRIMARY KEY, role TEXT, seen REAL, model TEXT);
CREATE TABLE IF NOT EXISTS metrics(id INTEGER PRIMARY KEY, ts REAL, data TEXT);
CREATE TABLE IF NOT EXISTS cache(k TEXT PRIMARY KEY, data TEXT, expires REAL);
CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY,ts REAL, model TEXT, tokens INTEGER, cached INTEGER);
CREATE TABLE IF NOT EXISTS pulls(id TEXT PRIMARY KEY, data TEXT);
"""

def one(c,sql,args=()):
    row=c.execute(sql,args).fetchone()
    return dict(row) if row else None

def value(c,k,default=None):
    row=c.execute('SELECT v FROM kv WHERE k=?',(k,)).fetchone()
    return json.loads(row[0]) if row else default

def setval(c,k,v):
    c.execute('INSERT OR REPLACE INTO kv VALUES(?,?)',(k,pack(v)))

def log(c,topic,message,job=None,alert=False):
    t=time.time()
    message=redact(message)[:1000]
    if alert and one(c,'SELECT id FROM log WHERE topic=? AND text=? AND alert=1 AND ts>?',(topic,message,t-1800)):
        alert=False
    c.execute('INSERT INTO log VALUES(NULL,?,?,?,?,?)',(t,topic,message,job,int(alert)))

def add_action(c,kind,payload,job=None):
    clean(payload)
    t=time.time()
    row=c.execute("INSERT OR IGNORE INTO actions VALUES(NULL,?,?,?,'pending','',?,?,?,NULL)",
                  (kind,digest(payload),pack(payload),t,t+86400,job))
    if row.rowcount:
        log(c,'approval',f'{kind} ready for review · {payload["title"]}',job,True)

def remember(c,key,repo,text,share=False):
    require(isinstance(key,str) and 0<len(key)<=200 and isinstance(text,str) and len(text)<=20000, 'Check memory size')
    clean([key,text])
    if repo:
        repo_id(repo)
    c.execute('INSERT OR REPLACE INTO memory VALUES(?,?,?,?,?)',(key,repo,text,time.time(),int(share)))

def enqueue(c,kind,key,payload,private=False):
    t=time.time()
    private=bool(private or payload.get('private'))
    repo=payload.get('repo','')
    if repo:
        repo_id(repo)
    clean(payload)
    cur=c.execute("""INSERT OR IGNORE INTO jobs
    VALUES(NULL,?,?,?,?,'queued',?,?,?,'Waiting',?,'{}','',0,'',0,'{}','',NULL)""",
                  (key,kind,repo,int(private),t,t,t,pack(payload)))
    if cur.rowcount:
        log(c,'queue',kind+' queued '+repo,cur.lastrowid)
        return cur.lastrowid

def expand(r,*fields):
    for k in fields:
        if r and r.get(k):
            r[k]=json.loads(r[k])
    return r

class Store:
    def __init__(self,root):
        self.root=Path(root).resolve()
        self.root.mkdir(exist_ok=True,parents=True,mode=0o700)
        self.file=self.root/'harbor.sqlite'
        with self.db() as c:
            c.execute('PRAGMA journal_mode=WAL')
            c.executescript(SCHEMA)
            prior=value(c,'workspace_type')
            expected='sandbox' if PART_ONE else 'real'
            if prior is None:
                require(not value(c,'control') or PART_ONE,'Use a fresh workspace for real data')
                setval(c,'workspace_type',expected)
            else:
                require(prior==expected,'Use a separate directory for sandbox and real data')
            if not value(c,'control'):
                setval(c,'control','stopped')
                setval(c,'next',0)
                setval(c,'settings',DEFAULTS)
                log(c,'system','Workspace initialized. External access is sealed.' if PART_ONE else 'Workspace initialized.')

    @contextmanager
    def db(self,write=False):
        c=sqlite3.connect(self.file,timeout=10,isolation_level=None)
        c.row_factory=sqlite3.Row
        try:
            if write:
                c.execute('BEGIN IMMEDIATE')
            yield c
            c.commit()
        except BaseException:
            c.rollback()
            raise
        finally:
            c.close()

    def get(self,k,default=None):
        with self.db() as c:
            return value(c,k,default)

    def put(self,k,v):
        with self.db(True) as c:
            setval(c,k,v)

    def rows(self,sql,args=()):
        with self.db() as c:
            return [dict(r) for r in c.execute(sql,args)]

    def settings(self):
        return DEFAULTS|self.get('settings',{})

    def configure(self,patch):
        validate(patch)
        with self.db(True) as c:
            old=DEFAULTS|value(c,'settings',{})
            updated=old|patch
            require(updated['min_stars']<=updated['max_stars'],'Invalid star range')
            setval(c,'settings',updated)
            if updated['interval_minutes']!=old['interval_minutes']:
                setval(c,'next',time.time()+60*updated['interval_minutes'])
            if old['mode']!=updated['mode'] or old['sync']!=updated['sync']:
                c.execute("UPDATE jobs SET checkpoint='{}' WHERE state IN ('running','queued')")
            if any(old[k]!=updated[k] for k in patch):
                c.execute("UPDATE jobs SET lease='',until=0,state='queued',stage='Configuration changed',attempts=max(0,attempts-1) WHERE state='running'")
                log(c,'settings','Changed '+', '.join(patch))

    def control(self,cmd):
        states={'start':'running','pause':'paused','stop':'stopped','emergency':'locked','reset':'stopped'}
        require(cmd in states, 'Unknown control')
        with self.db(True) as c:
            old=value(c,'control')
            require(old!='locked' or cmd=='reset','Reset the emergency latch first')
            require(cmd!='reset' or old=='locked','No emergency latch')
            if cmd in ('stop','emergency'):
                c.execute("UPDATE jobs SET lease='',state='queued',stage='Stopped',attempts=max(0,attempts-1) WHERE state='running'")
            if cmd=='emergency':
                c.execute("UPDATE actions SET status='revoked' WHERE status='approved'")
            setval(c,'control',states[cmd])
            log(c,'control','Agent '+states[cmd])

    def schedule(self,manual=False,now=None):
        now=time.time() if now is None else now
        with self.db(True) as c:
            s=DEFAULTS|value(c,'settings')
            local=datetime.fromtimestamp(now)
            a,b=s['quiet_from'],s['quiet_until']
            quiet=(local.hour-a)%24 < (b-a)%24
            if value(c,'control')!='running' or (not manual and (quiet or value(c,'next',0)>now)):
                return
            if one(c,"SELECT id FROM jobs WHERE kind='scan' AND state IN ('queued','running')"):
                return
            setval(c,'next',now+60*s['interval_minutes'])
            return enqueue(c,'scan','scan:'+secrets.token_hex(12),{'manual':manual})

    def queue(self,kind,key,data,private=False):
        with self.db(True) as c:
            return enqueue(c,kind,key,data,private)

    def beat(self,wid,role,model,job=None,lease=None):
        with self.db(True) as c:
            t=time.time()
            c.execute('INSERT OR REPLACE INTO workers VALUES(?,?,?,?)',(wid,role,t,redact(model)[:120]))
            if job is not None:
                return bool(c.execute("UPDATE jobs SET until=? WHERE id=? AND state='running' AND lease=? AND worker=? AND until>?",
                                      (t+45,job,lease,wid,t)).rowcount)
            return True

    def claim(self,wid,role,manual=False,now=None):
        t=time.time() if now is None else now
        with self.db(True) as c:
            s=DEFAULTS|value(c,'settings')
            if value(c,'control')!='running':
                return
            c.execute("""UPDATE jobs SET state=CASE WHEN attempts>? THEN 'failed' ELSE 'queued' END,
              lease='',stage='Worker disconnected',error='Expired lease',wake=? WHERE state='running' AND until<=?""",
                      (s['retries'],t,t))
            local=datetime.fromtimestamp(t)
            day=local.date().isoformat()
            quiet=(local.hour-s['quiet_from'])%24 < (s['quiet_until']-s['quiet_from'])%24
            count=c.execute("SELECT count(*) FROM jobs WHERE day=? AND kind='fix'",(day,)).fetchone()[0]
            recent=one(c,"SELECT id FROM workers WHERE role='local' AND seen>?",(t-s['prefer_seconds'],))
            for row in c.execute("SELECT * FROM jobs WHERE state='queued' AND wake<=? ORDER BY id",(t,)).fetchall():
                j=expand(dict(row),'data','checkpoint','result')
                if quiet and not (manual or j['data'].get('manual')):
                    continue
                if j['kind']=='scan':
                    if role!='manager':
                        continue
                else:
                    if role=='manager' or (count>=s['daily_limit'] and j['day']!=day):
                        continue
                    if role=='cloud':
                        if j['private'] or s['mode']=='local' or not s['sync']:
                            continue
                        if s['mode']=='hybrid' and (recent or t-j['created']<s['prefer_seconds']):
                            continue
                    elif role!='local' or s['mode']=='cloud' or (j['private'] and wid!='embedded'):
                        continue
                token=secrets.token_hex(20)
                c.execute("""UPDATE jobs SET state='running',lease=?,until=?,worker=?,updated=?,stage='Analyzing',
                 attempts=attempts+1,day=? WHERE id=?""",(token,t+45,wid,t,day,j['id']))
                log(c,'worker',wid+' claimed work',j['id'])
                return j|{'lease':token,'worker':wid,'attempts':j['attempts']+1}

    def valid(self,j):
        return bool(self.rows("SELECT id FROM jobs WHERE id=? AND state='running' AND lease=? AND until>?",(j['id'],j['lease'],time.time())))

    def locked(self,c,j):
        require(one(c,"SELECT id FROM jobs WHERE id=? AND state='running' AND lease=? AND until>?",
                    (j['id'],j['lease'],time.time())),'Stale worker lease')

    def checkpoint(self,j,stage,cp):
        with self.db(True) as c:
            self.locked(c,j)
            c.execute('UPDATE jobs SET stage=?,checkpoint=?,updated=? WHERE id=?',(stage,pack(cp),time.time(),j['id']))
            log(c,'stage',stage,j['id'])

    def finish(self,j,result,error='',retry=False):
        with self.db(True) as c:
            self.locked(c,j)
            s=DEFAULTS|value(c,'settings')
            t=time.time()
            error=redact(error)[:400]
            state='done'
            if error:
                state='queued' if retry and j['attempts']<=s['retries'] else 'failed'
            if not error and j['kind']=='fix':
                add_action(c,'contribution',result['proposal'],j['id'])
            c.execute('UPDATE jobs SET state=?,stage=?,lease=?,result=?,error=?,updated=?,wake=? WHERE id=?',
                      (state,{'done':'Complete','failed':'Needs attention','queued':'Retry pending'}[state],
                       '',pack(result),error,t,t+(min(900,15*2**j['attempts']) if error else 0),j['id']))
            note=error or result.get('summary','Complete')
            log(c,state,note,j['id'],bool(error))
            remember(c,f'job/{j["id"]}',j['repo'],redact(note)[:1000])

    def decide(self,aid,action,fp,note):
        require(action in ('approved','rejected','changes') and isinstance(note,str) and len(note)<=1000,'Invalid decision')
        clean(note)
        with self.db(True) as c:
            a=expand(one(c,'SELECT * FROM actions WHERE id=?',(aid,)),'payload')
            require(a and a['status']=='pending' and a['digest']==fp and digest(a['payload'])==fp,'Proposal changed or already decided')
            require(value(c,'control')!='locked','Emergency latch set')
            require(action!='approved' or a['expires']>time.time(),'Approval window expired')
            require(action!='changes' or note.strip(),'Describe the requested change')
            c.execute('UPDATE actions SET status=?,note=? WHERE id=?',(action,note,aid))
            repo=a['payload'].get('repo','')
            remember(c,f'decision/{aid}',repo,action+' '+note+' '+a['payload']['title'])
            if action=='changes' and a['kind']=='contribution':
                origin=expand(one(c,'SELECT * FROM jobs WHERE id=?',(a['job'],)),'data')
                enqueue(c,'fix',f'revise:{aid}',origin['data']|{'feedback':note,'prior':a['payload']['diff'][:6000],'revision':aid,'manual':True},origin['private'])
            log(c,'decision',f'{action} · {a["kind"]} {aid}',a['job'])

    def recall(self,query='',repo='',shared=False,limit=100):
        terms=set(re.findall(r'\w+',query.lower()))
        rows=self.rows('SELECT * FROM memory WHERE (?="" OR repo=? OR repo="") AND share>=? ORDER BY updated DESC LIMIT 2000',(repo,repo,int(shared)))
        def score(r):
            words=set(re.findall(r'\w+',(r['k']+' '+r['text']).lower()))
            return len(terms&words)/max(1,len(words)**0.5) + (0.1 if repo and r['repo']==repo else 0)
        return sorted([r for r in rows if not terms or score(r)>0],key=score,reverse=True)[:limit]

    def backup(self,dest):
        # Refuse replacement, even if the caller points to an existing backup.
        with Path(dest).open('xb'):
            pass
        os.chmod(dest,0o600)
        with self.db() as c:
            out=sqlite3.connect(dest)
            try:
                c.backup(out)
            finally:
                out.close()
