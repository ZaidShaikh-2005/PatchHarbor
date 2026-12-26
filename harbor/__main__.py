"""Single entry point for dashboard, headless operation and offline review."""
import argparse
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
from .store import Store, DEFAULTS, validate, log, setval, value
from .policy import PROFILE, PART_ONE, require, secret_file, pack
from .engine import Agent, snapshot
from .models import hardware

def restore(src,dest):
    src=Path(src).resolve(strict=True)
    require(not dest.exists(),'Choose a new directory for restore')
    old=sqlite3.connect(src.as_uri()+'?mode=ro',uri=True)
    try:
        require(old.execute('PRAGMA integrity_check').fetchone()==('ok',),'Corrupt database')
        require(old.execute("SELECT count(*) FROM sqlite_master WHERE type IN ('trigger','view')").fetchone()==(0,),'Unsupported backup')
        validate(value(old,'settings'))
        require(value(old,'workspace_type','sandbox')==('sandbox' if PART_ONE else 'real'),'Restore under the same profile type')
        new=Store(dest)
        with new.db() as c:
            old.backup(c)
        with new.db(True) as c:
            setval(c,'control','stopped')
            setval(c,'heartbeat',0)
            setval(c,'managed_model',None)
            c.execute("UPDATE actions SET status='revoked' WHERE status IN ('approved','sending')")
            c.execute("UPDATE jobs SET state='queued',lease='',until=0 WHERE state='running'")
            c.execute('DELETE FROM workers')
            log(c,'restore','Backup restored. Recheck settings before starting.')
    finally:
        old.close()

def main():
    if os.name!='nt':
        os.umask(0o077)
    cli=argparse.ArgumentParser(prog='python -m harbor')
    cli.add_argument('--home',type=Path,default=Path(os.getenv('HARBOR_HOME',str(Path.home()/('.patchharbor' if PART_ONE else '.patchharbor-live')))))
    cli.add_argument('--role',choices=['local','cloud','manager'],default='local')
    cli.add_argument('--port',type=int,default=8765)
    cli.add_argument('--key-file',type=Path)
    cli.add_argument('--name',default='node')
    cli.add_argument('--once',action='store_true')
    cli.add_argument('action',nargs='?',default='serve',choices=['serve','daemon','worker','demo','status','import-issue','tick','backup','restore','config','doctor','key','initialize','model','start','pause','stop','emergency','reset','export'])
    cli.add_argument('path',nargs='?')
    args=cli.parse_args()
    act=args.action
    if act=='restore':
        restore(args.path,args.home)
        return
    if act=='demo':
        require(PART_ONE,'Use sandbox mode for the offline demo')
        with tempfile.TemporaryDirectory() as d:
            store=Store(d)
            store.control('start')
            store.schedule(True)
            agent=Agent(store)
            for _ in range(3):
                if not agent.step():
                    break
            state=snapshot(store,agent)
            print(json.dumps(state['jobs'],indent=2))
            require(any(j['kind']=='fix' and j['state']=='done' for j in state['jobs']),'Demo did not finish')
            if args.path:
                with open(args.path,'x',encoding='utf-8') as out:
                    out.write(store.rows("SELECT json_extract(payload,'$.patch') patch FROM actions WHERE kind='contribution'")[0]['patch'])
        return
    store=Store(args.home)
    agent=Agent(store,args.role)
    if act=='serve':
        from .launcher import serve
        serve(store,args.role,args.port)
    elif act=='initialize':
        from .launcher import choose
        require(not PART_ONE and args.path and args.path!='demo-owner','Provide the GitHub username in read-only mode')
        require(not store.settings()['allow_github'],'Already initialized. Use config for updates.')
        print(json.dumps(choose(store,args.path),indent=2))
    elif act=='model':
        from .provision import provision
        provision(store)
        print('Local inference configured. Restart the controller to load the model.')
    elif act=='import-issue':
        from .local import local_issue
        print(local_issue(store,args.path) or 'Already queued')
    elif act=='key':
        print(secret_file(store.root,'dashboard.key'))
    elif act=='daemon':
        try:
            agent.loop()
        except KeyboardInterrupt:
            agent.close()
    elif act=='tick':
        agent.step()
    elif act=='worker':
        from .workers import work
        require(args.role!='manager' and args.key_file,'Specify worker role and its scoped key file')
        work(store,args.role,args.name,f'http://127.0.0.1:{args.port}',args.key_file.read_text().strip(),args.once)
    elif act=='doctor':
        import shutil
        print(json.dumps({'profile':PROFILE,'hardware':hardware(store.root),
            'tools':{k:bool(shutil.which(k)) for k in ('git','bwrap','docker','ollama','llama-server')}},indent=2))
    elif act=='config':
        if args.path:
            store.configure(json.loads(Path(args.path).read_text(encoding='utf8')))
        print(json.dumps(store.settings(),indent=2))
    elif act=='status':
        print(json.dumps(snapshot(store,agent)['jobs'],indent=2))
        print(store.get('control'))
    elif act=='export':
        with open(args.path,'x',encoding='utf8') as out:
            out.write(pack(snapshot(store,agent)|{'memory':store.rows('SELECT * FROM memory')}))
    elif act=='backup':
        store.backup(args.path)
    else:
        store.control(act)

if __name__=='__main__':
    main()
