"""A trusted coordinator grants scoped, expiring leases over a loopback SSH tunnel."""
import os
import re
import threading
import time
from urllib.parse import urlsplit
from .engine import prepare
from .models import exchange, Model, comfortable, hardware
from .policy import clean, digest, pack, require, redact
from .solve import solve, review
from .store import expand, one, log

def handle(db,role,op,p):
    name=p['name']
    require(role in ('local','cloud') and re.fullmatch('[a-zA-Z0-9_-]{1,32}',name),'Invalid worker')
    wid=role+'/'+name
    s=db.settings()
    require(s['sync'] and s['mode']!='local','Sync disabled')
    if op=='claim':
        db.beat(wid,role,s['provider'])
        j=db.claim(wid,role)
        if not j:
            return {}
        require(not j['private'] and not j['data'].get('private'),'Private job refused')
        issue=prepare(db,j,True)
        cp={k:j['checkpoint'][k] for k in ('plan','fingerprint') if k in j['checkpoint']}
        return {'issue':issue,'id':j['id'],'lease':j['lease'],'cp':cp,
                'options':{k:s[k] for k in ('test_seconds','test_mb','allow_tests','retries','context','max_tokens')}}
    jid=int(p['id'])
    lease=p['lease']
    if op=='beat':
        return {'valid':db.beat(wid,role,s['provider'],jid,lease)}
    with db.db() as c:
        j=expand(one(c,"SELECT * FROM jobs WHERE id=? AND worker=? AND lease=? AND state='running' AND private=0",(jid,wid,lease)),'data','checkpoint')
    require(j and db.valid(j),'Worker lease expired')
    if op=='failed':
        db.finish(j,{},'Worker stopped · '+redact(p['error'])[:200],True)
        return {}
    issue=prepare(db,j,True)
    plan=clean(p['plan'])
    review(issue,plan)
    cp={'plan':plan,'fingerprint':digest([issue,s['provider'],s['large']])}
    if op=='progress':
        db.checkpoint(j,'Remote validation',cp)
        return {}
    require(op=='complete','Unknown operation')
    # The client never gets to supply the final destination, diff, proof or review verdict.
    replay=s|{'retries':0}
    result=solve(issue,replay,Model(db,replay),lambda stage,cp:db.checkpoint(j,stage,cp),
                 lambda:db.valid(j),cp)
    require(result['proposal']['diff']==review(issue,plan)[1],'Worker proof mismatch')
    result['proposal']['fork']=s['owner']+'/'+j['repo'].split('/')[1]
    if issue.get('feedback_from_pr'):
        result['proposal']['local_only']=True
    db.finish(j,result)
    return {'verified':True}

def work(store,role,name,url,key,once=False,post=None):
    parsed=urlsplit(url)
    require(parsed.scheme=='http' and parsed.hostname=='127.0.0.1' and parsed.port and not parsed.username
            and parsed.path in ('','/') and not parsed.query and not parsed.fragment,'Use a loopback SSH tunnel')
    def call(op,payload):
        data=payload|{'name':name}
        if post:
            return post(op,data)
        return exchange(f"{url.rstrip('/')}/worker/{role}/{op}",'POST',data,
                        {'Authorization':'Bearer '+key},timeout=180)
    while True:
        settings=store.settings()
        if not comfortable(settings,hardware(store.root)):
            if once:
                return False
            time.sleep(15)
            continue
        task=call('claim',{})
        if not task:
            if once:
                return False
            time.sleep(5)
            continue
        args={'id':task['id'],'lease':task['lease']}
        stop=threading.Event()
        def pulse():
            while not stop.wait(7):
                try:
                    if not call('beat',args)['valid']:
                        stop.set()
                except Exception:
                    stop.set()
        thread=threading.Thread(target=pulse,daemon=True)
        thread.start()
        try:
            issue=task['issue']
            require(not issue['private'],'Private task')
            s=settings|task['options']
            s['allow_tests']=settings['allow_tests'] and s['allow_tests']
            s['allow_remote_ai']=False
            require(s['provider']!='compatible','Workers use loopback models only')
            plans=[]
            def checkpoint(stage,cp):
                if stage=='Reproducing':
                    plans.append(cp['plan'])
                    call('progress',args|{'plan':plans[-1]})
            solve(issue,s,Model(store,s),checkpoint,lambda:not stop.is_set(),task['cp'])
            call('complete',args|{'plan':plans[-1]})
        except Exception as e:
            if not stop.is_set():
                call('failed',args|{'error':type(e).__name__})
            if once:
                raise
        finally:
            stop.set()
            thread.join(2)
        if once:
            return True
