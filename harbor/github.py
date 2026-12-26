"""Read adapters, GitHub App authentication and a separate approved-write path."""
import base64
from datetime import datetime, timezone, timedelta
import os
import subprocess
import re
import time
from urllib.parse import quote, urlencode
from pathlib import Path
import jwt
from .models import exchange
from .credentials import protected_bytes, read
from .policy import (PART_ONE, PROFILE, READ_ONLY, check_files, clean, digest, live_only, repo_id, require,
                     path_ok, HIGH_RISK, INJECTION, NO_AI, PRIVATE, verify_approval, pack)
from .store import one, expand, value, log, setval

API='https://api.github.com'

def days(timestamp):
    return max(0,(datetime.now(timezone.utc)-datetime.fromisoformat(timestamp)).days)

def app_token(write=False):
    live_only()
    prefix='HARBOR_WRITER_' if write else 'HARBOR_READER_'
    kid=os.environ[prefix+'CLIENT_ID']
    iid=int(os.environ[prefix+'INSTALLATION'])
    key=Path(os.environ[prefix+'KEY_FILE'])
    now=int(time.time())
    assertion=jwt.encode({'iat':now-60,'exp':now+420,'iss':kid},protected_bytes(key),algorithm='RS256')
    scope={'contents':'write' if write else 'read','pull_requests':'write' if write else 'read','issues':'read'}
    response=exchange(f'{API}/app/installations/{iid}/access_tokens','POST',{'permissions':scope},
                      {'Authorization':'Bearer '+assertion})
    return response['token']

class GitHub:
    def __init__(self,s,write=False,transport=None,budget=120):
        self.s=s
        self.write=write
        self.left=budget
        self.authorized=lambda:True
        # Tests supply a function returning synthetic data, never a URL override.
        if transport is None:
            live_only()
            require(s['allow_github'] and (not write or s['allow_publish']),'GitHub denied')
            require(not write and s['owner']!='demo-owner','Select a real owner and a read-only profile')
            if PROFILE=='public':
                self.left=min(budget,48)
                self.transport=lambda path,method,data: exchange(API+path,method,data,timeout=35)
            elif PROFILE=='github-cli':
                def via_cli(path,method,data):
                    require(method=='GET' and data is None,'Read-only CLI transport')
                    try:
                        proc=subprocess.run(['gh','api','--hostname','github.com','--method','GET',path],
                            stdin=subprocess.DEVNULL,capture_output=True,timeout=45,check=False,
                            env=dict(os.environ,GH_PROMPT_DISABLED='1'))
                    except (OSError,subprocess.TimeoutExpired):
                        raise ConnectionError('GitHub CLI unavailable') from None
                    if proc.returncode:
                        if b'HTTP 404' in proc.stderr:
                            raise ValueError('Remote HTTP 404')
                        raise ConnectionError('Check GitHub CLI account and permissions')
                    require(len(proc.stdout)<2000000,'Response exceeded size budget')
                    return json.loads(proc.stdout)
                self.transport=via_cli
                require(self.call('/user')['login'].lower()==s['owner'].lower(),'GitHub account does not match configured owner')
            else:
                token=app_token(False)
                self.transport=lambda path,method,data: exchange(API+path,method,data,
                    {'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json'})
        else:
            self.transport=transport

    def call(self,path,method='GET',data=None,**query):
        require(self.authorized(),'Scan cancelled')
        require(path.startswith('/') and '..' not in path and self.left>0,'Invalid path or API budget exhausted')
        require(method=='GET' or (path=='/graphql' and data['query'].startswith('query ')) or self.write,'Read-only client')
        self.left-=1
        return self.transport(path+('?' + urlencode(query) if query else ''),method,data)

    def text(self,repo,path,ref,optional=False):
        try:
            blob=self.call(f'/repos/{repo_id(repo)}/contents/'+quote(path,safe='/'),ref=ref)
            require(blob['type']=='file' and blob['encoding']=='base64' and blob['size']<=64000,'Unsupported file')
            return base64.b64decode(blob['content']).decode('utf8')
        except ValueError as e:
            if optional and str(e)=='Remote HTTP 404':
                return ''
            raise

    def inbox(self):
        # GitHub App installation tokens cannot read a personal inbox.
        if PROFILE!='github-app' or not (os.getenv('HARBOR_INBOX_TOKEN') or os.getenv('HARBOR_INBOX_TOKEN_FILE')):
            return []
        token=read('HARBOR_INBOX_TOKEN')
        data=exchange(API+'/notifications?participating=true&per_page=20',
                      headers={'Authorization':'Bearer '+token})
        return clean([{'repo':repo_id(i['repository']['full_name']),'reason':i['reason'],
                      'title':i['subject']['title'][:160],'updated':i['updated_at']}
                     for i in data if not i['repository']['private']])

    def repositories(self):
        since=(datetime.now(timezone.utc)-timedelta(days=30)).date().isoformat()
        lang=self.s['languages'].split(',')[0].strip()
        results={}
        for term,sort in [('','stars'),(f'created:>{since}','stars'),('good-first-issues:>0','updated')]:
            query=f'archived:false is:public stars:>={self.s["min_stars"]} language:{lang} '+term
            rows=self.call('/search/repositories',q=query,sort=sort,per_page=8)
            for r in rows['items']:
                if r.get('private') or r.get('archived') or r.get('fork'):
                    continue
                age=days(r['created_at'])
                results[repo_id(r['full_name'])]={'repo':r['full_name'],'stars':r['stargazers_count'],
                  'stars_per_day':round(r['stargazers_count']/(age+1),2),'age':age,'topics':r.get('topics',[])}
        return sorted(results.values(),key=lambda r:-r['stars_per_day'])

    def discover(self):
        if PROFILE=='public':
            return self.public_discovery()
        found={}
        for label in ['bug','good first issue','help wanted','documentation','accessibility','performance','tests']:
            lang=self.s['languages'].split(',')[0].strip()
            query=f'is:issue is:open is:public archived:false no:assignee language:{lang} label:"{label}"'
            for i in self.call('/search/issues',q=query,sort='updated',per_page=3)['items']:
                repo='/'.join(i['repository_url'].split('/')[-2:])
                found[(repo_id(repo),int(i['number']))]=i
        items=[]
        for (repo,num),i in found.items():
            if self.left<38 or len(items)>=5:
                break
            try:
                items.append(self.inspect(repo,num))
            except (ValueError,UnicodeError):
                continue
        return items

    def public_discovery(self):
        # Read the issue list and project metadata first. Deeper inspection is
        # mandatory before any job is eligible for a sandbox.
        lang=self.s['languages'].split(',')[0].strip()
        seen=set()
        out=[]
        for labels in ('label:"bug" label:"good first issue"', 'label:"help wanted"'):
            q=f'is:issue is:open is:public archived:false no:assignee language:{lang} '+labels
            items=self.call('/search/issues',q=q,per_page=10,sort='updated')['items']
            for item in items:
                if self.left<3 or len(out)>=6:
                    break
                repo=repo_id('/'.join(item['repository_url'].split('/')[-2:]))
                if repo in seen or item['state']!='open' or item.get('locked') or item.get('assignees') or item.get('pull_request'):
                    continue
                seen.add(repo)
                try:
                    r=self.call('/repos/'+repo)
                    if r['private'] or r['archived'] or r['disabled'] or not r.get('license'):
                        continue
                    names=[x['name'].lower() for x in item['labels']]
                    if any(re.search('covered.by.pr|in.progress|claimed|duplicate|wontfix',v) for v in names):
                        continue
                    text=item['title']+' '+(item.get('body') or '')
                    if HIGH_RISK.search(text) or NO_AI.search(text) or re.search(r'(?i)masking miss|bypass|crashes the .*server',text):
                        continue
                    easy='good first issue' in names
                    candidate=clean(dict(repo=repo,number=int(item['number']),title=item['title'],
                         body=(item.get('body') or '')[:3000],comments=[],related=[],guidelines='',
                         guidelines_checked=False,state='open',assigned=False,stars=r['stargazers_count'],
                         contributors=None,age_days=days(r['pushed_at']),created_days=days(r['created_at']),
                         response=None,difficulty='easy' if easy else 'medium',minutes=30 if easy else 90,
                         language=r['language'] or lang,topics=r.get('topics',[]),labels=names,
                         branch=r['default_branch'],private=False,license=r['license']['spdx_id'],
                         dependencies=[],screening='Manual policy and linked PR check required',url=item['html_url']))
                    out.append(candidate)
                except (ValueError,UnicodeError):
                    continue
        for idx,row in enumerate(out):
            if self.left<14:
                break
            if 'bug' not in row['labels'] or row['language']!='Python':
                continue
            try:
                out[idx]=self.inspect(row['repo'],row['number'])|{'url':row['url']}
            except ValueError:
                out[idx]=None
        return [i for i in out if i]

    def inspect(self,repo,num):
        root='/repos/'+repo_id(repo)
        r=self.call(root)
        require(not r['archived'] and not r['disabled'],'Unavailable repository')
        issue=self.call(root+'/issues/'+str(int(num)))
        require('pull_request' not in issue and issue['state']=='open' and not issue['assignees'] and not issue['locked'],'Not actionable')
        require(issue['comments']<=50,'Long discussion requires manual review')
        branch=r['default_branch']
        sha=self.call(root+'/commits/'+quote(branch,safe=''))['sha']
        comments=self.call(root+f'/issues/{num}/comments',per_page=50)
        related=self.call('/search/issues',q=f'repo:{repo} is:open "#{num}" in:title,body',per_page=10)
        require(not related.get('incomplete_results') and related.get('total_count',0)<=10,'Check related work manually')
        links=[{'title':x['title'],'number':x['number'],'pr':'pull_request' in x}
               for x in related['items'] if x['number']!=num]
        guidelines=[]
        for path in ['CONTRIBUTING.md','.github/CONTRIBUTING.md','docs/CONTRIBUTING.md','README.md','AGENTS.md']:
            t=self.text(repo,path,sha,True)
            if t:
                guidelines.append((path,t))
        alltext='\n'.join(t for _,t in guidelines)
        require(not NO_AI.search(alltext) and not INJECTION.search(alltext),'Contribution policy conflict')
        checked=any('CONTRIBUTING' in p for p,_ in guidelines)
        contrib=self.call(root+'/contributors',per_page=100)
        labels=[l['name'].lower() for l in issue['labels']]
        easy='good first issue' in labels
        responded=any(c.get('author_association') in ('OWNER','MEMBER','COLLABORATOR') for c in comments)
        return clean(dict(repo=repo,number=num,title=issue['title'],body=(issue['body'] or '')[:6000],
          comments=[c['body'][:800] for c in comments],related=links,guidelines=alltext[:5000],
          guidelines_checked=checked,state=issue['state'],assigned=bool(issue['assignees']),
          stars=r['stargazers_count'],contributors=len(contrib),age_days=days(r['pushed_at']),
          created_days=days(r['created_at']),response=100 if responded else 0,difficulty='easy' if easy else 'medium',
          minutes=30 if easy else 90,language=r['language'] or '',topics=r.get('topics',[]),labels=labels,
          sha=sha,branch=branch,private=r['private'],license=(r.get('license') or {}).get('spdx_id'),dependencies=[]))

    def snapshot(self,i):
        repo=repo_id(i['repo'])
        tree=self.call(f'/repos/{repo}/git/trees/'+i['sha'],recursive=1)
        require(not tree['truncated'],'Truncated tree')
        sources={}
        dependencies=[]
        for obj in tree['tree']:
            p=obj['path']
            require(obj['mode'] not in ('120000','160000'),'Symlinks and submodules require review')
            if p in ['requirements.txt','pyproject.toml','Pipfile','setup.cfg']:
                dependencies.append(self.text(repo,p,i['sha'])[:1600])
            if p.endswith('.py'):
                path_ok(p)
                require(obj['size']<=64000 and len(sources)<40 and self.left>4,'Snapshot outside automatic limits')
                sources[p]=self.text(repo,p,i['sha'])
        return clean(i|{'files':check_files(sources),'dependencies':dependencies})

    def profile(self):
        owner=self.s['owner']
        repo_id(owner+'/profile')
        user=self.call('/users/'+owner)
        repos=self.call(f'/users/{owner}/repos',type='owner',sort='pushed',per_page=50)
        projects=[]
        for r in repos:
            if r['private'] or r['fork'] or r['archived'] or r['name'].lower()==owner.lower() or r['owner']['login'].lower()!=owner.lower():
                continue
            name=repo_id(r['full_name'])
            try:
                readme=self.text(name,'README.md',r['default_branch'],True)
                clean(readme)
            except ValueError:
                readme=''
            releases=self.call('/repos/'+name+'/releases',per_page=1)
            projects.append({'repo':name,'description':r['description'] or '','topics':r['topics'],
              'language':r.get('language') or '','stars':r['stargazers_count'],'readme':readme[:9000],
              'release':releases[0]['tag_name'] if releases else '', 'features':re.findall(r'^[-*] ([\w ][^\n]{5,110})$',readme,re.M)[:4],
              'audience':(r.get('language') or 'open-source')+' developers'})
            if len(projects)>=6:
                break
        discussions=[]
        for project in (projects[:2] if PROFILE=='github-app' else []):
            term=' '.join(project['topics'][:2])
            if not term:
                continue
            data=self.call('/graphql','POST',{'query':'''query Match($q:String!){search(query:$q,type:DISCUSSION,first:8){
              nodes{... on Discussion {title url repository{nameWithOwner isPrivate} category{name}}}}}''',
               'variables':{'q':term+' is:public'}})
            for d in (data.get('data') or {}).get('search',{}).get('nodes',[]):
                if d and d.get('repository') and not d['repository']['isPrivate']:
                    discussions.append({'title':d['title'],'repo':d['repository']['nameWithOwner'],'url':d['url'],
                                        'showcase':'show' in d['category']['name'].lower()})
        return clean(dict(login=owner,followers=user['followers'],bio=user['bio'] or '',projects=projects,
                   profile_readme=any(r['name'].lower()==owner.lower() for r in repos),discussions=discussions))

    def monitor(self,repo,num):
        base=f'/repos/{repo_id(repo)}'
        n=int(num)
        pr=self.call(base+f'/pulls/{n}')
        comments=self.call(base+f'/issues/{n}/comments',per_page=50)
        reviews=self.call(base+f'/pulls/{n}/reviews',per_page=50)
        inline=self.call(base+f'/pulls/{n}/comments',per_page=50)
        notes=[(x.get('body') or '')[:1000] for x in comments+reviews+inline
               if x.get('author_association') in ('MEMBER','OWNER','COLLABORATOR') and x.get('body')]
        return clean({'repo':repo,'number':n,'status':'merged' if pr.get('merged') else pr['state'],'notes':notes[-8:]})

    def publish(self,p,guard):
        """Only create a new branch in a verified, existing owner fork and a draft PR."""
        require(self.write,'Read-only client')
        repo=repo_id(p['repo'])
        fork=repo_id(self.s['owner']+'/'+repo.split('/')[1])
        require(fork==p['fork'] and fork!=repo and re.fullmatch(r'harbor/issue-\d+-[a-f0-9]{8}',p['branch']),'Invalid destination')
        info=self.call('/repos/'+fork)
        require(info['fork'] and info['parent']['full_name']==repo and not info['private'],'Verify the public fork')
        base='/repos/'+repo
        r=self.call(base)
        require(not r['private'] and r['default_branch']==p['base'],'Repository changed')
        issue=self.call(base+'/issues/'+str(int(p['number'])))
        require(issue['state']=='open' and not issue['assignees'] and not issue['locked'],'Issue is no longer available')
        links=self.call('/search/issues',q=f'repo:{repo} is:pr is:open "#{int(p["number"])}" in:title,body',per_page=1)
        require(not links.get('incomplete_results') and links.get('total_count')==0,'Possible duplicate PR')
        head=self.call(base+'/commits/'+quote(p['base'],safe=''))
        require(head['sha']==p['sha'],'Base changed. Run review again.')
        check_files(p['changes'])
        def write(path,data):
            guard()
            return self.call(path,'POST',data)
        git='/repos/'+fork+'/git/'
        entries=[dict(path=k,mode='100644',type='blob',content=v) for k,v in p['changes'].items()]
        tree=write(git+'trees',{'base_tree':head['commit']['tree']['sha'],'tree':entries})
        commit=write(git+'commits',{'message':p['title'],'tree':tree['sha'],'parents':[p['sha']]})
        write(git+'refs',{'ref':'refs/heads/'+p['branch'],'sha':commit['sha']})
        return write(base+'/pulls',dict(title=p['title'],body=p['body'],base=p['base'],draft=True,
                                head=self.s['owner']+':'+p['branch']))

def dispatch(store,aid,fingerprint,writer=None,notifier=None):
    """Atomic single-use authorization. A lost response is never retried automatically."""
    if writer is None and notifier is None:
        live_only()
        require(False,'External delivery is disabled in this read-only release')
    with store.db(True) as c:
        a=expand(one(c,'SELECT * FROM actions WHERE id=?',(aid,)),'payload')
        require(a and a['kind'] in ('contribution','notification'),'Manual export only')
        require(not a['payload'].get('local_only'),'Private proposal cannot be sent')
        verify_approval(a,fingerprint)
        require(value(c,'control')=='running','Start required')
        s=value(c,'settings')
        is_pr=a['kind']=='contribution'
        require(s['allow_publish'] and s['allow_github'] if is_pr else s['allow_alerts'],'Permission denied')
        c.execute("UPDATE actions SET status='sending' WHERE id=?",(aid,))
        log(c,'dispatch',f'Attempt {aid}')
    def guard():
        require(store.get('control')=='running' and time.time()<a['expires'] and store.settings()==s,'Dispatch interrupted')
    try:
        guard()
        if is_pr:
            response=(writer or GitHub(s,True)).publish(a['payload'],guard)
            result={'repo':a['payload']['repo'],'number':int(response['number']),'status':'open','notes':[],'action':aid}
        else:
            from .growth import send_alert
            (notifier or send_alert)(a['payload'])
            result={'sent':True}
        with store.db(True) as c:
            c.execute("UPDATE actions SET status='sent',receipt=? WHERE id=?",(pack(result),aid))
            if is_pr:
                c.execute('INSERT OR REPLACE INTO pulls VALUES(?,?)',(str(aid),pack(result)))
            log(c,'dispatch',f'Sent {aid}')
    except Exception:
        with store.db(True) as c:
            c.execute("UPDATE actions SET status='uncertain' WHERE id=?",(aid,))
            log(c,'dispatch',f'Check remote state for {aid} before retrying',alert=True)
        raise
