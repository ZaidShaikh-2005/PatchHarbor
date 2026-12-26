"""Code analysis, constrained development, independent review and proof generation."""
import ast
import difflib
import io
import os
from pathlib import Path
import re
import subprocess as sp
import tempfile
import tokenize
from .policy import check_files, clean, digest, require, repo_id, HIGH_RISK, NO_AI
from .sandbox import Sandbox

REG='test_harbor_regression.py'
def is_test(p):
    return p.split('/')[-1].startswith('test') or 'tests' in p.split('/')

def analyze(issue):
    files=check_files(issue['files'])
    words=set(re.findall(r'\w+', (issue['title']+' '+issue['body']).lower()))
    records=[]
    for p,source in files.items():
        require(max(map(len,source.splitlines()),default=0)<5000,'Oversized line')
        # Parse for symbols only. Never import the project into this process.
        syms=re.findall(r'^(?:async )?(?:def|class) (\w+)',source,re.M)
        deps=re.findall(r'^(?:from|import) ([\w.]+)',source,re.M)
        score=len(words & set(re.findall(r'\w+', (p+' '+source).lower())))
        records.append(dict(path=p,symbols=syms[:25],imports=deps[:20],score=score,test=is_test(p),
                            indent='tabs' if '\n\t' in source else 'spaces'))
    return sorted(records,key=lambda r:-r['score'])

def literal(s):
    require(len(s)<=300 and not re.search(r'[\[\]{}():;*]',s),'Examples must be literal scalar values')
    v=ast.literal_eval(s)
    require(type(v) in (bool,int,float,str,type(None)),'Only scalar values')
    return repr(v)

def reported_example(issue):
    """Infer a regression from a literal example, enumerate local comparison edits."""
    match=re.search(r'Expected:\s*([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)\(([^()\n]{0,300})\)\s*==\s*([^\n]+)',issue['body'])
    require(match,'Rules need Expected: module.function(1, 2) == 3. Choose a coding model for other reports.')
    mod,func,args,expected=match.groups()
    require(not func.startswith('_'),'Private symbol')
    args=', '.join(literal(v.strip()) for v in args.split(',') if v.strip())
    expr=f'{func}({args})'
    test=f'import unittest\nfrom {mod} import {func}\n\n\nclass TestRegression(unittest.TestCase):\n    def test_report(self):\n        self.assertEqual({expr}, {literal(expected.strip())})\n'
    path=mod+'.py'
    require(path in issue['files'] and not is_test(path),'Example module missing')
    return path,test,expr

def rule_candidates(issue):
    path,test,expr=reported_example(issue)
    code=issue['files'][path]
    pairs={'<':'<=','>':'>=','<=':'<','>=':'>','==':'!=','!=':'=='}
    lines=code.splitlines(keepends=True)
    for tok in tokenize.generate_tokens(io.StringIO(code).readline):
        if tok.type!=tokenize.OP or tok.string not in pairs:
            continue
        n,col=tok.start
        line=lines[n-1]
        alt=pairs[tok.string]
        yield {'test':test,'edits':[{'path':path,'before':line,'after':line[:col]+alt+line[tok.end[1]:]}],
               'root':f'The {tok.string} comparison at {path} line {n} gives the wrong result for {expr}.',
               'solution':f'Use {alt} for that comparison and preserve the function signature.',
               'alternatives':'Compare a one-operator change with a special case for this input. Prefer the general comparison.'}

def review(issue,plan):
    clean(plan)
    original=check_files(issue['files'])
    require(REG not in original,'Regression path occupied')
    edits=plan['edits']
    require(type(edits) is list and 1<=len(edits)<=4,'Patch must be small')
    for k in ['root','solution','alternatives','test']:
        require(isinstance(plan[k],str) and 0<len(plan[k])<4000,'Missing explanation or test')
    after=original.copy()
    for edit in edits:
        p=edit['path']
        require(p in original and not is_test(p) and not p.endswith('__init__.py'),'Only existing implementation files may change')
        a,b=edit['before'],edit['after']
        require(isinstance(a,str) and isinstance(b,str) and a.strip() and b.strip() and a!=b
                and len(a)+len(b)<=8000 and after[p].count(a)==1,'Ambiguous edit')
        after[p]=after[p].replace(a,b,1)
    after[REG]=plan['test']
    check_files(after)
    require('def test_' in after[REG] and 'assert' in after[REG],'Missing regression assertion')
    diff=''
    for p in sorted(after):
        if after[p]==original.get(p):
            continue
        require(after[p].endswith('\n') and (not original.get(p) or original[p].endswith('\n')),'Normalize final newline before review')
        delta=list(difflib.unified_diff(original.get(p,'').splitlines(True),after[p].splitlines(True),
                  'a/'+p if p in original else '/dev/null','b/'+p))
        added='\n'.join(line[1:] for line in delta if line.startswith('+') and not line.startswith('+++'))
        require(not re.search(r'(?i)\b(os|socket|subprocess|sys|ctypes|requests|urllib|http|pip|pickle|eval|exec|open|compile|importlib|shutil|pathlib|unittest\.skip\w*|mock|__\w+__)\b|#\s*(noqa|type: *ignore)',added),'Sensitive API or test suppression needs manual review')
        require(all(line==line.rstrip() and len(line)<=120 and '\t' not in line for line in added.splitlines()),'Formatting review failed')
        diff+='diff --git a/'+p+' b/'+p+'\n'+('new file mode 100644\n' if p not in original else '')+''.join(delta)
    require(len(diff)<18000 and len(diff.splitlines())<180 and any(after[p]!=original[p] for p in original),'Excessive or empty change')
    return after,diff

def git_artifact(original,after,title):
    """Use an empty, temporary Git environment. No clone, hooks, credentials or remote."""
    with tempfile.TemporaryDirectory() as d:
        env={k:v for k,v in os.environ.items() if k in ('PATH','SystemRoot','SYSTEMROOT')}
        env.update(HOME=d,GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL=os.devnull,GIT_TERMINAL_PROMPT='0',
                   GIT_AUTHOR_NAME='PatchHarbor Review',GIT_AUTHOR_EMAIL='review@example.invalid',
                   GIT_COMMITTER_NAME='PatchHarbor Review',GIT_COMMITTER_EMAIL='review@example.invalid',
                   GIT_AUTHOR_DATE='2001-01-01T00:00:00Z',GIT_COMMITTER_DATE='2001-01-01T00:00:00Z')
        def git(*args):
            r=sp.run(['git','-c','core.hooksPath='+os.devnull,'-c','core.autocrlf=false',*args],
                     env=env,cwd=d,capture_output=True,timeout=12)
            require(r.returncode==0,'Git validation failed')
            return r.stdout.decode('utf-8')
        git('init','-q','--template=','-b','review')
        for snapshot,msg in [(original,'Test snapshot'),(after,title)]:
            for path,src in snapshot.items():
                f=Path(d)/path
                f.parent.mkdir(exist_ok=True,parents=True)
                f.write_text(src,encoding='utf-8',newline='')
            git('add','--','.')
            git('diff','--cached','--check')
            git('commit','-qm',msg)
        return git('format-patch','-1','--stdout','--no-signature')

PLAN=('Find the smallest maintainable fix. Return {"root":"...","alternatives":"...","solution":"...",'
      '"test":"complete Python unittest module with an assertion","edits":[{"path":"file.py",'
      '"before":"unique exact original substring","after":"replacement"}]}. No test edits, I/O, new dependencies or shell.')
def solve(issue,s,model,checkpoint=lambda stage,data:None,alive=lambda:True,cp=None):
    repo_id(issue['repo'])
    clean(issue)
    require(not HIGH_RISK.search(issue['title']+' '+issue['body']) and not NO_AI.search(issue['guidelines'])
            and issue['state']=='open' and not issue['assigned'] and issue['guidelines_checked'],'Issue requires manual triage')
    require(issue['language']=='Python' and 'bug' in issue['labels'],'Automatic validation is limited to Python bugs')
    analysis=analyze(issue)
    sandbox=Sandbox(s,alive)
    cp=cp or {}
    ctx={k:issue.get(k) for k in ('title','body','comments','guidelines','related','dependencies','feedback','prior','memory')}
    ctx.update(style=s['style'],files={a['path']:issue['files'][a['path']] for a in analysis[:8]})
    rules=s['provider']=='rules'
    candidates=rule_candidates(issue) if rules else None
    fixed_test=None
    if not rules:
        try:
            _,fixed_test,_=reported_example(issue)
        except (SyntaxError,ValueError,TypeError):
            pass
    failure='No safe candidate found'
    original=issue['files']
    existing=None
    if any(is_test(p) for p in original):
        checkpoint('Testing existing suite',{'analysis':analysis})
        existing=sandbox.run(original)
        require(not existing['error'],'Existing suite cannot load in this sandbox')
    previous=cp.get('plan') if cp.get('fingerprint')==digest([issue,s['provider'],s['large']]) else None
    seen=set()
    review_block=None
    for i in range(6 if rules else 1+s['retries']):
        require(alive(),'Task cancelled')
        if previous:
            plan,previous=previous,None
        elif rules:
            plan=next(candidates,None)
            if plan is None:
                break
        else:
            plan=model.chat(PLAN,ctx)
            if fixed_test:
                # The reporter's literal expected value is an independent test oracle.
                plan=plan|{'test':fixed_test}
        try:
            after,diff=review(issue,plan)
            require(diff not in seen, 'Candidate already evaluated. A distinct change is required.')
            seen.add(diff)
            if issue.get('prior'):
                require(diff!=issue['prior'],'Revision needs a different solution')
            progress={'fingerprint':digest([issue,s['provider'],s['large']]),'plan':plan,'analysis':analysis}
            checkpoint('Reproducing',progress)
            baseline=sandbox.run(original|{REG:plan['test']})
            require(not existing or baseline['run']>existing['run'],'Regression was not added to the suite')
            require(baseline['fail']>=1 and not baseline['error'] and any('test_harbor_regression' in t for t in baseline['failed']),
                    'Regression did not reproduce an assertion failure')
            progress['baseline']=baseline
            checkpoint('Testing patch',progress)
            regression=sandbox.run(after,REG)
            require(regression['success'] and not regression['skipped'],'New test failed after the fix')
            fixed=sandbox.run(after)
            require(fixed['success'] and fixed['run']>=baseline['run'] and fixed['skipped']<=baseline['skipped'],
                    'Full suite failed or lost coverage')
            checkpoint('Independent review',progress|{'fixed':fixed})
            review_note='Static checks passed. Edits are scoped, tests preserved, whitespace checked.'
            if not rules:
                verdict=model.chat('Review a Python change independently. Compare original and proposed code with the reported requirement. Check for unrelated changes, test weakening and regressions. Explain a concrete error if present. Return JSON with a boolean accept and a short reason.',
                    {'review_packet':[
                     {'requirement':issue['title']+' — '+issue['body']},
                     {'previous_code':[e['before'] for e in plan['edits']]},
                     {'proposed_code':[e['after'] for e in plan['edits']]},
                     {'new_test':plan['test']},
                     {'before_assertion_log':baseline['log'][-500:]},
                     {'after_suite_log':fixed['log'][-500:]}
                    ]},False)
                if verdict.get('accept') is not True:
                    review_block=progress|{'fixed':fixed,'diff':diff,'review':str(verdict.get('reason','No verdict'))[:750]}
                    checkpoint('Review blocked',review_block)
                    raise ValueError('Reviewer requested changes: '+review_block['review'][:360])
                review_note+=' '+str(verdict['reason'])[:600]
            number=int(issue['number'])
            title='Fix #'+str(number)+' · '+issue['title'].splitlines()[0][:94]
            patch=git_artifact(original,after,title)
            branch=f'harbor/issue-{number}-{digest(diff)[:8]}'
            detail=f"{baseline['fail']} failing before, {fixed['run']} tests after, {fixed['skipped']} skipped, 0 failures."
            if not existing:
                detail+=' No existing test suite was present.'
            body=f"Refs #{number}\n\n{plan['root']}\n\n{plan['solution']}\n\nValidation in the isolated Python snapshot: {detail}\n\nPrepared with PatchHarbor automated tooling (review coordinator: {s['provider']}). Worker proposals may be AI-assisted. Please review the generated changes."
            proposal=clean(dict(title=title,body=body,repo=issue['repo'],number=number,base=issue['branch'],sha=issue['sha'],
                branch=branch,changes={p:v for p,v in after.items() if v!=original.get(p)},diff=diff,
                patch=patch,review=review_note,alternatives=plan['alternatives'],
                test_source='literal example' if fixed_test or rules else 'model',existing=existing,baseline=baseline,after=fixed,regression=regression))
            return {'summary':detail,'proposal':proposal,'analysis':analysis}
        except (ValueError,KeyError,TypeError) as e:
            failure=str(e)[:500]
            ctx['review_feedback']=failure
            ctx['previous_plan']=plan
    if review_block:
        checkpoint('Review blocked',review_block)
        raise ValueError('Tests passed but review blocked: '+review_block['review'][:340])
    raise ValueError(failure)
