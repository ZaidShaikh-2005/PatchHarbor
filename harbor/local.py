"""Opt-in, explicit file manifests for private all-local regression work."""
import json
from pathlib import Path
from .policy import clean, check_files, digest, path_ok, require, repo_id, NO_AI
from .store import Store
from .models import Model
from .solve import solve

def load_manifest(path):
    manifest=Path(path).resolve(strict=True)
    require(manifest.stat().st_size<64000,'Manifest too large')
    info=clean(json.loads(manifest.read_text(encoding='utf-8')))
    require(info.get('authorized') is True and info.get('ai_permitted') is True and
            info.get('guidelines') and not NO_AI.search(info['guidelines']),'Check contribution policy and authorization')
    require(type(info['files']) is list and 1<=len(info['files'])<=80,'List the required source and test files')
    files={}
    for name in info['files']:
        path_ok(name)
        f=manifest.parent
        for part in name.split('/'):
            f=f/part
            require(not f.is_symlink() and not getattr(f,'is_junction',lambda:False)(),'Links are not accepted')
        require(f.resolve(strict=True).is_relative_to(manifest.parent) and f.is_file() and f.stat().st_size<=64000,'Invalid source')
        files[name]=f.read_text(encoding='utf8')
    return {'repo':repo_id(info['repo']),'number':int(info['number']),'title':info['title'],'body':info['body'],
            'state':'open','labels':['bug'],'language':'Python','private':True,'assigned':False,
            'files':check_files(files),'guidelines':info['guidelines'],'guidelines_checked':True,
            'comments':info.get('comments',[]),'related':[],'sha':digest(files)[:40],'branch':'local-snapshot',
            'manual':True,'local_only':True}

def local_issue(db,path):
    issue=load_manifest(path)
    s=db.settings()
    require(s['mode']=='local' and s['provider']!='compatible','Private manifests require local execution')
    return db.queue('fix','manifest:'+digest(issue),issue,True)
