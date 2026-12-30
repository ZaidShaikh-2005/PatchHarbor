"""Loopback dashboard API. No cookies, CORS, third-party scripts or default passwords."""
from contextlib import asynccontextmanager
import hmac
import hashlib
import json
from pathlib import Path
import re
import time
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, JSONResponse, Response
from .engine import Agent, snapshot, add_fix, revise_from_feedback
from .github import dispatch
from .policy import PART_ONE, clean, digest, pack, require, secret_file, redact
from .store import add_action, remember, expand, one, log, value, setval
from .workers import handle

UI=Path(__file__).with_name('ui')
# Only shipped UI resources are available before sign-in.
THEME_ASSETS={
    'world.js':'text/javascript', 'world.css':'text/css',
    'fonts/pressstart2p.ttf':'font/ttf', 'fonts/rajdhani.ttf':'font/ttf'
}
PUBLIC_PATHS={'/','/app.js','/style.css','/identity'} | {'/'+name for name in THEME_ASSETS}

def create_app(store,role='local',background=True):
    agent=Agent(store,role)
    admin=secret_file(store.root,'dashboard.key')
    keys={r:secret_file(store.root,r+'.key') for r in ('local','cloud')}

    @asynccontextmanager
    async def lifespan(app):
        if background:
            agent.start()
        yield
        agent.close()

    app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None,lifespan=lifespan)

    @app.middleware('http')
    async def shield(req:Request,next_handler):
        host=req.headers.get('host','')
        if not re.fullmatch(r'(?:127\.0\.0\.1|localhost)(?::\d{1,5})?',host):
            return Response(status_code=403)
        if req.headers.get('origin') not in (None,'http://'+host,'https://'+host):
            return Response(status_code=403)
        path=req.url.path
        if path not in PUBLIC_PATHS:
            expected=admin
            if path.startswith('/worker/'):
                expected=keys.get(path.split('/')[2])
            if not expected or not hmac.compare_digest(req.headers.get('authorization','').encode(),('Bearer '+expected).encode()):
                return Response(status_code=401)
            if req.method=='POST':
                length=req.headers.get('content-length','')
                if not length.isdigit() or len(length)>7 or int(length)>100000 or 'transfer-encoding' in req.headers:
                    return Response(status_code=413)
                if req.headers.get('content-type','').split(';')[0]!='application/json':
                    return Response(status_code=415)
        result=await next_handler(req)
        result.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
             'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
        return result

    @app.exception_handler(ValueError)
    @app.exception_handler(PermissionError)
    @app.exception_handler(KeyError)
    @app.exception_handler(TypeError)
    @app.exception_handler(AssertionError)
    async def invalid(req,exc):
        return JSONResponse({'error':redact(exc)[:250] if isinstance(exc,(ValueError,PermissionError)) else 'Invalid input'},status_code=400)

    @app.get('/')
    def index():
        return FileResponse(UI/'index.html')

    @app.get('/identity')
    def identity(nonce:str):
        require(re.fullmatch('[a-f0-9]{48}',nonce),'Invalid controller challenge')
        return {'proof':hmac.new(admin.encode(),('harbor:'+nonce).encode(),hashlib.sha256).hexdigest()}

    @app.get('/app.js')
    def script():
        return FileResponse(UI/'app.js',media_type='text/javascript')

    @app.get('/style.css')
    def style():
        return FileResponse(UI/'style.css')

    def static_asset(name):
        def asset():
            return FileResponse(UI/name,media_type=THEME_ASSETS[name])
        return asset

    for name in THEME_ASSETS:
        app.add_api_route('/'+name,static_asset(name),methods=['GET'])

    @app.get('/api/state')
    def state():
        return snapshot(store,agent)

    @app.post('/api/control')
    def control(data:dict):
        store.control(data['command'])
        if data['command']=='start' and data.get('scan'):
            store.schedule(True)
        return {'control':store.get('control')}

    @app.post('/api/settings')
    def configure(data:dict):
        store.configure(data)
        return store.settings()

    @app.post('/api/scan')
    def scan():
        require(store.get('control')=='running','Start the agent first')
        return {'job':store.schedule(True)}

    @app.post('/api/fix')
    def fix(data:dict):
        with store.db(True) as c:
            item=next((i for i in value(c,'opportunities',[]) if i['key']==data['key']),None)
            require(item and value(c,'control')=='running','Start and scan first')
            jid=add_fix(c,item,True)
            require(jid,'Already queued or attempted at this revision')
            return {'job':jid}

    @app.get('/api/job/{jid}')
    def job(jid:int):
        with store.db() as c:
            j=expand(one(c,'SELECT * FROM jobs WHERE id=?',(jid,)),'data','checkpoint','result')
            require(j,'Unknown job')
            j.pop('lease')
            return j

    @app.post('/api/retry')
    def retry(data:dict):
        with store.db(True) as c:
            changed=c.execute("""UPDATE jobs SET state='queued',attempts=0,stage='Retry',wake=0,checkpoint='{}',
                data=json_set(data,'$.manual',1) WHERE id=? AND state='failed'""",(int(data['id']),))
            require(changed.rowcount,'Only failed jobs can retry')
            log(c,'retry','Requested by owner',int(data['id']))
        return {}

    @app.get('/api/action/{aid}')
    def action(aid:int):
        with store.db() as c:
            a=expand(one(c,'SELECT * FROM actions WHERE id=?',(aid,)),'payload','receipt')
            require(a,'Missing proposal')
            return a

    @app.post('/api/decide')
    def decide(data:dict):
        store.decide(int(data['id']),data['status'],data['digest'],data.get('note',''))
        return {}

    @app.post('/api/draft')
    def draft(data:dict):
        with store.db(True) as c:
            item=next((d for d in value(c,'drafts',[]) if digest(d)==data['digest'] or d['title']==data['digest']),None)
            require(item,'Unknown draft')
            if 'body' in data:
                body=data['body']
                require(isinstance(body,str) and 20<len(body)<6000 and item['repo'] in body and 'I maintain' in body,'Keep the ownership disclosure and repository')
                item=item|{'body':body}
            require(not one(c,'SELECT id FROM actions WHERE digest=?',(digest(item),)),'This exact draft is already on file')
            add_action(c,'draft',item)
        return {}

    @app.post('/api/feedback')
    def feedback(data:dict):
        return {'job':revise_from_feedback(store,int(data['id']))}

    @app.post('/api/dispatch')
    def send(data:dict):
        dispatch(store,int(data['id']),data['digest'])
        return {}

    @app.get('/api/memory')
    def memory(q:str='',repo:str=''):
        if q.strip() and store.settings()['semantic']:
            from .retrieval import semantic
            try:
                return semantic(store,q,repo)
            except (ConnectionError,KeyError):
                raise ValueError('Check your local embedding model')
        return store.recall(q[:500],repo,limit=500)

    @app.post('/api/memory')
    def write(data:dict):
        key=data['k']
        with store.db(True) as c:
            if data.get('delete') is True:
                require(data.get('confirm')==key,'Confirm deletion by exact key')
                c.execute('DELETE FROM memory WHERE k=?',(key,))
                c.execute('DELETE FROM cache')
            else:
                remember(c,key,data.get('repo',''),data['text'],data.get('share') is True)
            log(c,'memory','Owner updated a memory record')
        return {}

    @app.get('/api/export')
    def report():
        obj=snapshot(store,agent)
        obj['memory']=store.rows('SELECT * FROM memory')
        return JSONResponse(obj,headers={'Content-Disposition':'attachment; filename="PatchHarbor-report.json"'})

    @app.post('/worker/{worker_role}/{op}')
    def worker(worker_role:str,op:str,data:dict):
        return handle(store,worker_role,op,data)

    return app
