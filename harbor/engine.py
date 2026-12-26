"""Scheduler, durable scans, leases and job execution."""
import json
import os
import threading
import time
from . import fixtures
from .policy import PART_ONE, PROFILE, clean, digest, pack, redact, require
from .store import Store, enqueue, value, setval, log, add_action, remember, expand, one
from .github import GitHub
from .growth import rank, strategy, drafts, notify
from .models import hardware, comfortable, Model
from .solve import solve

def history(store):
    return [expand(x,'data') for x in store.rows('SELECT * FROM metrics ORDER BY id DESC LIMIT 90')][::-1]

def public_view(i):
    return {k:v for k,v in i.items() if k not in ('files','dependencies','comments','body','guidelines','memory','prior')}

def add_fix(c,i,manual=False):
    require(i.get('eligible') and i.get('files'),'Issue needs manual review or a fresh snapshot')
    return enqueue(c,'fix',f"{i['key']}@{i['sha']}",i|{'manual':manual},i['private'])

def scan(store,j,s,source=None):
    if not PART_ONE and not source:
        source=GitHub(s,budget=180)
    if source:
        source.authorized=lambda:store.valid(j) and store.get('control') in ('running','paused')
    store.checkpoint(j,'Discovering',{})
    inbox=source.inbox() if source else []
    if source:
        repos=source.repositories()
        profile=source.profile()
        items=source.discover()
    else:
        items=fixtures.demo()
        profile=fixtures.profile()
        repos=[dict(repo=items[0]['repo'],stars=82,age=20,stars_per_day=3.9,topics=['cli','testing'])]
    if s['mode']!='local':
        items=[i for i in items if not i['private']]
    matches=rank(items,s,store.recall(limit=500))
    store.checkpoint(j,'Reviewing activity',{'ranked':len(matches)})
    pulls=[]
    prior=history(store)
    events=[]
    old_threads={digest(x) for x in store.get('inbox',[])}
    for entry in inbox:
        if digest(entry) not in old_threads:
            events.append(('github',entry['repo']+' · '+entry['reason']+' · '+entry['title']))
    for row in store.rows('SELECT * FROM pulls'):
        old=json.loads(row['data'])
        new=old
        if source and old['status']=='open':
            new=source.monitor(old['repo'],old['number'])|{'action':old['action']}
        if new['status']=='merged' and old['status']!='merged':
            events.append(('merge',f"{old['repo']} #{old['number']} merged"))
        if new['notes']!=old['notes']:
            events.append(('maintainer',f"Feedback on {old['repo']} #{old['number']}"))
        pulls.append(new)
    plan=strategy(profile,prior,matches,pulls,s['goal'])
    if prior:
        for repo,n in plan['metrics']['projects'].items():
            if n//s['milestone']>prior[-1]['data']['projects'].get(repo,n)//s['milestone']:
                events.append(('milestone',f'{repo} reached {n} stars'))
    if source:
        for i in matches[:s['daily_limit']]:
            if i['eligible']:
                if source.left<6:
                    i['eligible']=False
                    continue
                try:
                    i.update(source.snapshot(i))
                except ValueError:
                    i['eligible']=False
    for i in matches:
        if not i.get('files'):
            i['eligible']=False
    proposals=[]
    for project in profile['projects']:
        try:
            venue=next((m for m in plan['opportunities'] if m['repo']==project['repo']),None)
            proposals.extend(drafts(project,venue))
        except ValueError:
            events.append(('review','Project needs details before drafting'))
    t=time.time()
    with store.db(True) as c:
        store.locked(c,j)
        setval(c,'inbox',inbox)
        decisions=c.execute("SELECT count(*) FROM log WHERE topic='decision' AND text LIKE 'approved%'").fetchone()[0]
        plan['metrics']['decisions']=decisions
        points=prior[-5:]+[{'ts':t,'data':plan['metrics']}]
        plan['intervals']=[]
        for left,right in zip(points,points[1:]):
            if right['ts']-left['ts']<300 and left['data']==right['data']:
                continue
            shifts={k:right['data'].get(k,0)-left['data'].get(k,0) for k in ('decisions','merged','followers','stars')}
            plan['intervals'].append({'from':left['ts'],'to':right['ts'],'merges':shifts['merged'],**shifts})
        setval(c,'opportunities',matches)
        setval(c,'repositories',repos)
        setval(c,'growth',plan)
        setval(c,'drafts',proposals)
        for p in pulls:
            c.execute('INSERT OR REPLACE INTO pulls VALUES(?,?)',(str(p['action']),pack(p)))
            if p['notes']:
                remember(c,'maintainer/'+str(p['action']),p['repo'],'\n'.join(p['notes']))
        if not one(c,'SELECT id FROM metrics WHERE ts>?',(t-300,)) or not prior or prior[-1]['data']!=plan['metrics']:
            c.execute('INSERT INTO metrics VALUES(NULL,?,?)',(t,pack(plan['metrics'])))
        for topic,message in events:
            log(c,topic,message,j['id'],True)
        for i in matches:
            key='issue/'+i['key']
            if i['score']>=75 and not one(c,'SELECT k FROM memory WHERE k=?',(key,)):
                log(c,'opportunity',f"High match · {i['key']}",j['id'],True)
            remember(c,key,i['repo'],i['title']+' · score '+str(i['score']))
        for i in [r for r in matches if r['eligible'] and r.get('files')][:s['daily_limit']]:
            if s['auto_fix'] and s['allow_tests']:
                add_fix(c,i,j['data']['manual'])
        if proposals:
            add_action(c,'draft',proposals[0],j['id'])
        report=f"{len(matches)} opportunities, {len(proposals)} drafts, {plan['metrics']['merged']} merged PRs."
        setval(c,'report',{'at':t,'summary':report,'goals':plan['weekly'],'events':events})
    return {'summary':report}

def revise_from_feedback(store,aid):
    with store.db(True) as c:
        pull=expand(one(c,'SELECT * FROM pulls WHERE id=?',(str(aid),)),'data')
        require(pull and pull['data']['notes'] and pull['data']['status']=='open','No open feedback')
        old=expand(one(c,'SELECT j.* FROM jobs j JOIN actions a ON j.id=a.job WHERE a.id=?',(aid,)),'data','result')
        feedback='\n'.join(pull['data']['notes'])
        return enqueue(c,'fix','feedback:'+digest([aid,feedback]),old['data']|{
            'feedback':feedback,'feedback_from_pr':True,'prior':old['result']['proposal']['diff'][:6000],'manual':True},old['private'])

def prepare(store,j,shared=False):
    data=j['data'].copy()
    data['memory']=[row['text'][:400] for row in store.recall(data['title'],j['repo'],shared,4)]
    return data

class Agent:
    def __init__(self,store,role='local',scan_source=None):
        self.store=store
        self.role=role
        self.source=scan_source
        self.stop=threading.Event()
        self.thread=None
        self.hw={}
        self.sampled=0

    def reading(self):
        if time.time()-self.sampled>=5:
            self.hw=hardware(self.store.root)
            self.sampled=time.time()
        return self.hw

    def process(self,j,role,s):
        db=self.store
        cancelled=threading.Event()
        def alive():
            return not self.stop.is_set() and not cancelled.is_set() and db.valid(j)
        def pulse():
            while not cancelled.wait(8):
                if not db.beat(j['worker'],role,s['provider'],j['id'],j['lease']):
                    cancelled.set()
        h=threading.Thread(target=pulse,daemon=True)
        h.start()
        try:
            if j['kind']=='scan':
                result=scan(db,j,s,self.source)
            else:
                issue=prepare(db,j,role=='cloud' or s['provider']=='compatible')
                require(not (j['private'] and (role!='local' or s['provider']=='compatible')),'Private work is local only')
                model=Model(db,s,j['private'])
                result=solve(issue,s,model,lambda stage,cp:db.checkpoint(j,stage,cp),alive,j['checkpoint'])
                if j['private'] or issue.get('feedback_from_pr'):
                    result['proposal'].update(fork='local-only',local_only=True)
                else:
                    result['proposal']['fork']=s['owner']+'/'+issue['repo'].split('/')[1]
            if alive():
                db.finish(j,result)
        except Exception as e:
            if alive():
                msg=str(e) if isinstance(e,(ValueError,RuntimeError,ConnectionError,PermissionError)) else 'Check input or configuration'
                db.finish(j,{},f'{type(e).__name__}: '+redact(msg)[:340],isinstance(e,(ConnectionError,TimeoutError)))
        finally:
            cancelled.set()
        return True

    def step(self):
        db=self.store
        s=db.settings()
        db.put('heartbeat',time.time())
        if db.get('control')!='running':
            return False
        db.schedule()
        if not comfortable(s,self.reading()):
            if time.time()-db.get('throttled',0)>300:
                with db.db(True) as c:
                    setval(c,'throttled',time.time())
                    log(c,'resource','Resource limit reached. Work deferred.',alert=True)
            return False
        if self.role!='manager':
            db.beat('embedded',self.role,s['provider'])
        j=db.claim('scheduler','manager')
        if j:
            return self.process(j,'manager',s)
        if self.role!='manager':
            j=db.claim('embedded',self.role)
            if j:
                return self.process(j,self.role,s)
        return False

    def loop(self):
        while not self.stop.is_set():
            try:
                active=self.step()
                notify(self.store,self.store.settings(),PART_ONE)
            except Exception as exc:
                with self.store.db(True) as c:
                    log(c,'error','Scheduler error · '+type(exc).__name__,alert=True)
                active=False
            self.stop.wait(.15 if active else 3)

    def start(self):
        self.thread=threading.Thread(target=self.loop,daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(4)

def snapshot(store,agent):
    s=store.settings()
    jobs=[expand(r,'result') for r in store.rows("""SELECT id,kind,repo,private,state,stage,created,updated,attempts,error,worker,
        json_object('summary',json_extract(result,'$.summary'),'tests',json_extract(result,'$.proposal.after.run'),
        'failed',json_extract(checkpoint,'$.baseline.fail')) result FROM jobs ORDER BY id DESC LIMIT 80""")]
    acts=store.rows("""SELECT id,kind,digest,status,note,created,expires,job,json_extract(payload,'$.title') title
               FROM actions ORDER BY id DESC LIMIT 100""")
    return dict(profile=PROFILE,sealed=PART_ONE,control=store.get('control'),settings=s,heartbeat=store.get('heartbeat',0),
       opportunities=[public_view(i) for i in store.get('opportunities',[])],repos=store.get('repositories',[]),
       jobs=jobs,actions=acts,growth=store.get('growth',{}),metrics=history(store),report=store.get('report',{}),
       next=store.get('next'),logs=store.rows('SELECT * FROM log ORDER BY id DESC LIMIT 140'),
       usage=store.rows('SELECT model,count(*) calls,sum(tokens) tokens,sum(cached) hits FROM usage GROUP BY model'),
       workers=store.rows('SELECT * FROM workers ORDER BY seen DESC LIMIT 20'),hardware=agent.reading(),
       pulls=[expand(p,'data')['data'] for p in store.rows('SELECT * FROM pulls')],
       drafts=store.get('drafts',[]),now=time.time())
