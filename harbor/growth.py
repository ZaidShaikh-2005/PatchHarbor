"""Relevance-based recommendations, draft generation and notification routing."""
from collections import Counter
import hashlib
import os
import re
import smtplib
import ssl
import subprocess
import time
from email.message import EmailMessage
from .credentials import read
from .policy import clean, digest, live_only, require, repo_id, PRIVATE, INJECTION, HIGH_RISK, NO_AI, pack
from .store import log, add_action, value, setval
from .models import exchange

def words(s):
    return set(re.findall(r'[a-z0-9+#-]{3,}',s.lower()))-{'the','and','for','with','this','tool','tools','open','your','github','from'}

def rank(items,s,history):
    interests=words(s['skills']+' '+s['goal'])
    langs={v.strip().lower() for v in s['languages'].split(',') if v.strip()}
    scored={}
    for i in items:
        key=f"{i['repo']}#{i['number']}"
        if key in scored or i['state']!='open' or i['assigned'] or any(r.get('pr') for r in i['related']):
            continue
        if (not i['license'] or i['license']=='NOASSERTION' or NO_AI.search(i['guidelines'])
            or (s['guidelines'] and not i['guidelines_checked']) or HIGH_RISK.search(i['title']+' '+i['body'])
            or INJECTION.search(pack(i)) or PRIVATE.search(pack(i))):
            continue
        if not (s['min_stars']<=i['stars']<=s['max_stars'] and i['age_days']<=s['max_age_days']
                and (i['contributors'] if i['contributors'] is not None else 1)>=s['min_people'] and i['minutes']<=s['max_minutes']
                and (i['response'] or 0)>=s['min_response'] and s['difficulty'] in ('any',i['difficulty'])):
            continue
        if langs and i['language'].lower() not in langs:
            continue
        tags=words(' '.join(i['topics']+[i['title'],i['language']]+i['labels']))
        overlap=tags & interests
        if not words(s['stack'])<=tags or (interests and not overlap):
            continue
        delta=sum(4 if r['text'].startswith('approved') else -6 for r in history
                  if r['repo']==i['repo'] and r['k'].startswith('decision/'))
        points=28+min(24,8*len(overlap))+max(0,15-i['age_days'])+ (i['response'] or 0)//6+max(0,15-i['minutes']//6)
        scored[key]=i|{'key':key,'score':min(100,max(0,points+max(-15,min(12,delta)))),
                       'match':sorted(overlap),'eligible':i['language']=='Python' and 'bug' in i['labels'] and i['guidelines_checked']}
    return sorted(scored.values(),key=lambda i:-i['score'])

def strategy(profile,prior,opportunities,pulls,goal):
    projects=sorted(profile['projects'],key=lambda p:-p['stars'])
    goals=[]
    if not profile['bio']:
        goals.append('Add a one-line bio about '+goal.lower()+'.')
    if not profile['profile_readme']:
        goals.append('Add a profile README with one working example and a link to your strongest project.')
    reviews=[]
    matches=[]
    for p in projects:
        repo=repo_id(p['repo'])
        require(repo.split('/')[0].lower()==profile['login'].lower(),'Owner mismatch')
        text=p['readme']
        title=repo.split('/')[1]
        desc=p['description'] or next((line for line in text.splitlines() if line.strip() and not line.startswith(('#','<','!','['))),title)[:140]
        topics=words(' '.join([p['language'],desc]+p['topics']))
        missing=[label for label,regex in [('quick start','usage|install|quick ?start'),('example','example|demo|\x60\x60\x60'),
                 ('contributing','contribut'),('license','licen[cs]e')] if not re.search(regex,text,re.I)]
        if missing:
            goals.append('Add '+', '.join(missing)+' to '+repo+'.')
        phrases=Counter(re.findall(r'\b[a-z][a-z0-9-]{2,}\b',desc.lower()+' '+text.lower()))
        suggestions=sorted([v for v in topics if re.fullmatch('[a-z][a-z0-9-]{1,49}',v)],key=lambda v:(-phrases[v],v))[:6]
        reviews.append(dict(repo=repo,description=desc.rstrip('.')+' for '+p['audience']+'.',
                       topics=suggestions,missing=missing,stars=p['stars'],features=p['features'],audience=p['audience']))
        for d in profile.get('discussions',[]):
            common=topics & words(d['title'])
            if d['showcase'] and len(common)>=2:
                matches.append(dict(repo=repo,venue=d['repo'],title=d['title'],url=d['url'],topics=sorted(common),
                   advice='Check the showcase rules. Share a reproducible example and disclose ownership.'))
    stars=sum(p['stars'] for p in projects)
    merged=sum(p['status']=='merged' for p in pulls)
    curr={'followers':profile['followers'],'stars':stars,'merged':merged,'projects':{p['repo']:p['stars'] for p in projects}}
    trend=[]
    if prior:
        last=prior[-1]['data']
        for repo,n in curr['projects'].items():
            if repo in last['projects']:
                trend.append({'repo':repo,'change':n-last['projects'][repo]})
    communities=[{'repo':i['repo'],'action':f"Review #{i['number']}, reproduce locally and document one measurable result.",'skills':i['match']}
                 for i in opportunities if not i['private']][:4]
    if communities:
        goals.append(communities[0]['action']+' Project: '+communities[0]['repo'])
    return {'metrics':curr,'profile':reviews,'pins':[p['repo'] for p in projects[:3]],'weekly':goals[:5],
            'opportunities':matches,'communities':communities,'star_changes':trend,'goal':goal,
            'launch':['Validate the quick start on a clean machine.','Prepare one short example for DEV or Hashnode.',
                      'Share only in a permitted showcase, then compare the next weekly snapshot.']}

def drafts(project,match=None):
    repo=repo_id(project['repo'])
    name=repo.split('/')[1]
    purpose=project['description'] or next((line for line in project['readme'].splitlines() if len(line)>20 and not line.startswith('#')),'')
    require(purpose and project['audience'],'Need project details')
    top=', '.join(project['features'][:3]) or purpose
    example=next((v for v in project['readme'].splitlines() if re.match(r'^(?:python |npm |pip |cargo |go )',v)),None)
    require(len(purpose.strip())>=15 and not purpose.isupper(),'Needs a descriptive project summary')
    intro=f"I maintain {repo}. {purpose.rstrip('.')}." 
    link='https://github.com/'+repo
    audience=project['audience']
    framing=f'A project update for {audience}.'
    how=f"Start with the README example ({example}), then" if example else 'Read the setup section in the repository, then'
    versions=project.get('release')
    content={
     'Announcement':('LinkedIn',f'{framing}\n\n{intro} What would you like to see in a worked example?'),
     'Tutorial':('DEV',f'{intro}\n\n1. {how} prepare one representative input.\n2. Try {top}.\n3. Compare the result with your existing workflow. Check one empty input too.\n4. Record the exact version and output if you report a problem.'),
     'Demo script':('Video',f'{intro}\n\n0–10s Show the problem facing {audience}.\n10–30s Show the input. {how} demonstrate {top}.\n30–45s Compare input and output on screen and mention one limitation.'),
     'Comparison':('Hashnode',f'{intro} For {audience}, compare {name} with a manual workflow on the same sample. Check {top}. Measure setup time, output accuracy and steps to recover from a bad input. Publish measured results with the sample.'),
     'Collaboration':('Project discussion',f'{intro} I would welcome a small reproducible example from {audience} that exercises {top}. Please remove private data before sharing.')}
    if versions:
        content['Release']=('Project discussion',f'{intro} Version {versions} is available. Review release notes at {link}/releases before updating. Try {top} on a copy of your input.')
    if match:
        require(match['repo']==repo and len(match['topics'])>=2,'Unrelated venue')
        content['Showcase']=(match['venue'],f"{intro} For this showcase on {', '.join(match['topics'])}, try {top}. Feedback on the example is welcome.")
    return [clean({'title':f'{name} · {kind}','repo':repo,'venue':venue,'body':text+'\n\n'+link+
              ('\nIf it helps, feel free to star the repo or follow my GitHub for updates.' if kind=='Announcement' else ''),
              'kind':kind,'disclosure':'Owner-authored project, assisted draft. Check facts and community rules.'})
            for kind,(venue,text) in content.items()]

def recipient(channel):
    return os.environ['HARBOR_TELEGRAM_CHAT' if channel=='telegram' else 'HARBOR_EMAIL_TO']

def send_alert(payload):
    live_only()
    channel=payload['channel']
    who=recipient(channel)
    require(digest(who)==payload['recipient_hash'],'Destination changed')
    if channel=='telegram':
        reply=exchange('https://api.telegram.org/bot'+read('HARBOR_BOT_TOKEN')+'/sendMessage',
                       'POST',{'chat_id':who,'text':payload['body']})
        require(reply.get('ok'),'Delivery failed')
    else:
        message=EmailMessage()
        message['From']=os.environ['HARBOR_EMAIL_FROM']
        message['To']=who
        message['Subject']=payload['title']
        message.set_content(payload['body'])
        with smtplib.SMTP_SSL(os.environ['HARBOR_SMTP'],465,context=ssl.create_default_context(),timeout=12) as client:
            client.login(os.environ['HARBOR_SMTP_USER'],read('HARBOR_SMTP_PASS'))
            client.send_message(message)

def notify(store,s,sealed):
    with store.db(True) as c:
        rows=c.execute('SELECT * FROM log WHERE alert=1 AND id>? ORDER BY id LIMIT 20',(value(c,'notice',0),)).fetchall()
        if not rows:
            return
        setval(c,'notice',rows[-1]['id'])
        text=f"PatchHarbor has {len(rows)} updates. Review your private dashboard."
        for channel in ('email','telegram'):
            if not sealed and s['allow_alerts'] and s[channel]:
                who=recipient(channel)
                add_action(c,'notification',{'channel':channel,'recipient_hash':digest(who),
                    'title':f'{channel} alert ending {who[-4:]}','body':text,'event':rows[-1]['id']})
    if s['desktop'] and os.name=='nt' and not sealed:
        subprocess.Popen(['powershell.exe','-NoProfile','-NonInteractive','-File',
            str(__import__('pathlib').Path(__file__).resolve().parents[1]/'scripts'/'Notify.ps1'),str(len(rows))],
            creationflags=subprocess.CREATE_NO_WINDOW)
