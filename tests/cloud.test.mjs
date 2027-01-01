import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import worker from '../cloud/worker.mjs';
import test from 'node:test';
const d=new DatabaseSync(':memory:');
d.exec(readFileSync(new URL('../drizzle/0000_patchharbor.sql',import.meta.url),'utf8'));
d.exec(readFileSync(new URL('../drizzle/0001_public_grants.sql',import.meta.url),'utf8'));
d.exec(readFileSync(new URL('../drizzle/0002_autopilot_report.sql',import.meta.url),'utf8'));
const site='https://unit.invalid';
const env={PH_VAULT:'ef'.repeat(32),PH_OWNER_ID:'17',PH_ORIGIN:site,DB:{prepare:sql=>({bind:(...args)=>{
 const p=d.prepare(sql);
 return {first:()=>p.get(...args),run:()=>({meta:p.run(...args)}),all:()=>({results:p.all(...args)})};
}}),batch:q=>q.map(st=>st.run())}};
const cookies=new Map();
async function visit(who,path,body,headers={}){
 const jar=cookies.get(who)||new Map();
 const req=new Request(site+path,{method:body?'POST':'GET',headers:{origin:site,'content-type':'application/json','x-patchharbor':'1',cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...headers},body:body&&JSON.stringify(body)});
 const r=await worker.fetch(req,env);
 for(const c of r.headers.getSetCookie()){
  assert.ok(c.includes('HttpOnly; SameSite=Lax'));const entry=c.split(';')[0];
  jar.set(entry.split('=')[0],entry.slice(entry.indexOf('=')+1));
 }
 cookies.set(who,jar);
 return r;
}
const a='a'.repeat(40),b='b'.repeat(40),owner={id:17,login:'alice'},repo={id:44,full_name:'alice/demo',owner,private:false,default_branch:'main',permissions:{push:true}};
const issue={number:15,state:'open',title:'Fix typo in greeting',body:'Correct the welcome heading in README.md',updated_at:'2026-01-01',assignees:[]};
let searchCalls=[],searchEnabled=false;
let posts=[],nextUser=owner,problem=false,malformed=false,changed=false,modelCalls=0,doc='Wlcome\n';
const inst={account:owner,app_slug:'patchharbor-sample',id:12,permissions:{contents:'write',pull_requests:'write'}};
const gh='https://api.github.com',base='/repos/alice/demo';
globalThis.fetch=async(input,opts={})=>{
 const u=new URL(input),path=u.pathname,body=opts.body?JSON.parse(opts.body):null;
 const ok=o=>Response.json(o);
 if(u.host==='github.com'&&path==='/login/oauth/access_token'){
  assert.ok(body.code_verifier);return ok({access_token:'test-'+nextUser.login,expires_in:3600})
 }
 if(u.host==='openrouter.ai'){
  if(path==='/api/v1/auth/keys')return ok({key:'example-ai-only'});
  modelCalls++;assert.equal(body.model,'openrouter/free');assert(!opts.body.includes('test-alice'));assert(!opts.body.includes('private note'));
  return ok({choices:[{message:{content:JSON.stringify({path:malformed?'other.md':'README.md',before:'Wlcome',after:'Welcome',summary:'Fix a typo.'})}}]});
 }
 assert.equal(u.origin,gh);
 if(path==='/app-manifests/wronguser/conversions')return ok({owner:{id:19},external_url:site,client_id:'example',client_secret:'only-in-test',slug:'patchharbor-sample'});
 if(path==='/app-manifests/wrongsite/conversions')return ok({owner,external_url:'https://other.invalid/',url:site,client_id:'example',client_secret:'only-in-test',slug:'patchharbor-sample'});
 if(path==='/app-manifests/registration/conversions')return ok({owner,external_url:site+'/',client_id:'example',client_secret:'only-in-test',slug:'patchharbor-sample'});
 if(path==='/user/installations')return ok({total_count:1,installations:[inst]});
 if(path==='/user/installations/12/repositories')return ok({total_count:3,repositories:[repo,{...repo,private:true,full_name:'alice/private'},{...repo,owner:{id:123},full_name:'other/demo'}]});
 if(path==='/user')return ok(opts.headers.Authorization==='Bearer test-bob'?{id:91,login:'bob'}:owner);
 if(opts.method==='POST'){
  posts.push({path,body});
  if(path===base+'/git/trees')return ok({sha:b});
  if(path===base+'/git/commits')return ok({sha:b});
  if(path===base+'/git/refs')return ok({object:{sha:b}});
  if(path===base+'/pulls')return problem?ok({}):ok({number:32});
 }
 if(path===base)return ok(repo);
 if(path==='/search/issues'&&searchEnabled){searchCalls.push(u.searchParams.get('q'));return ok({items:[{...issue,repository_url:gh+base}]})}
 if(path===base+'/issues/'+issue.number)return ok(issue);
 if(path===base+'/git/ref/heads/main')return ok({object:{sha:changed?b:a}});
 if(path===base+'/git/trees/'+a)return ok({tree:[{type:'blob',mode:'100644',path:'README.md',size:Buffer.byteLength(doc)}]});
 if(path===base+'/contents/README.md')return ok({type:'file',size:Buffer.byteLength(doc),content:Buffer.from(doc).toString('base64'),encoding:'base64',sha:b});
 if(path===base+'/git/commits/'+a)return ok({tree:{sha:a}});
 if(path===base+'/pulls')return ok([]);
 throw Error('Unexpected request');
};
const get=async(w,p)=>(await visit(w,p)).json();
async function connect(who,provider,callback){
 const r=await visit(who,'/auth/'+provider);
 assert.equal(r.status,303);
 const link=new URL(r.headers.get('location'));
 const cb='/auth/'+callback+'?code=sample&state='+link.searchParams.get('state');
 assert.equal((await visit('intruder',cb)).headers.get('location'),null);
 assert.equal((await visit(who,cb)).status,303);
}
let alice,bob,p;
const input={repo:'alice/demo',number:15,confirm:true};
test('reject mismatched app owner or external_url before saving OAuth configuration',async()=>{
 for(const code of ['wronguser','wrongsite']){
  const html=await (await visit('owner','/setup/github')).text();
  const state=html.match(/new\?state=([\w-]+)/)[1];
  const r=await visit('owner','/auth/registered?code='+code+'&state='+state);
  assert((await r.text()).includes('Only the verified GitHub owner'));
  assert.equal((await get('anon','/api/me')).ready,false);
 }
});
test('anonymous boundary, verified owner manifest and separate OAuth states',async()=>{
 assert.equal((await visit('anon','/api/dashboard')).status,401);
 const register=await (await visit('owner','/setup/github')).text();
 const cb='/auth/registered?code=registration&state='+register.match(/new\?state=([\w-]+)/)[1];
 assert.equal((await visit('owner',cb)).status,303);
 assert.equal((await get('anon','/api/me')).ready,true);
 assert(!d.prepare('select config from ph_app').get().config.includes('only-in-test'));
 await connect('alice','github','authorized');
 await connect('alice','ai','model');
 alice=(await get('alice','/api/me')).user;
 assert(alice.ai);assert(!JSON.stringify(alice).includes('test-alice'));
 nextUser={id:91,login:'bob'};
 await connect('bob','github','authorized');
 bob=(await get('bob','/api/me')).user;
 assert.notEqual(alice.account,bob.account);assert(!bob.ai);
});
test('verify only the signed-in owner’s public repo with both write permissions',async()=>{
 assert.equal((await visit('anonymous','/api/access')).status,401);
 assert.deepEqual((await get('alice','/api/access')).repos,['alice/demo']);
 assert.deepEqual((await get('bob','/api/access')).repos,[]);
 inst.permissions.contents='read';
 assert.deepEqual((await get('alice','/api/access')).repos,[]);
 inst.permissions.contents='write';
 inst.suspended_at='today';
 assert.deepEqual((await get('alice','/api/access')).repos,[]);
 inst.suspended_at=null;
});
test('CSRF, account binding and private cloud notes',async()=>{
 const note={...input,title:'Greeting',note:'private note',account:alice.account};
 assert.equal((await visit('alice','/api/save',note,{origin:'https://evil.invalid'})).status,403);
 assert.equal((await visit('bob','/api/save',note)).status,409);
 assert.equal((await visit('alice','/api/save',note)).status,200);
 assert.equal((await get('alice','/api/dashboard')).saved[0].note,note.note);
 assert.equal((await get('bob','/api/dashboard')).saved.length,0);
});
test('reject private repos, unsafe files, changed policies and ungrounded edits',async()=>{
 const generate=()=>visit('alice','/api/generate',{...input,account:alice.account});
 repo.private=true;assert.equal((await generate()).status,403);repo.private=false;
 issue.body='Do not use AI';assert.equal((await generate()).status,422);issue.body='Fix the typo';
 assert.equal((await visit('alice','/api/generate',{...input,account:alice.account,path:'.github/workflows/release.yml'})).status,400);
 malformed=true;assert.equal((await generate()).status,422);malformed=false;
 p=await (await generate()).json();
 assert.equal(p.content,'Welcome\n');assert.equal(posts.length,0);
 assert.equal((await visit('bob','/api/fix/'+p.id)).status,404);
});
test('exact approval, target, freshness, no default-branch edits or duplicate submissions',async()=>{
 const req={account:alice.account,id:p.id,approval:p.approval,confirm:true,target:repo.full_name};
 const send=opts=>visit('alice','/api/submit',{...req,...opts});
 assert.equal((await send({confirm:false})).status,403);
 assert.equal((await send({approval:'wrong'})).status,409);
 assert.equal((await send({target:'bob/demo'})).status,409);
 changed=true;assert.equal((await send()).status,409);changed=false;
 assert.equal(posts.length,0);
 assert.equal((await send()).status,200);
 assert.equal(posts.length,4);assert(posts[2].body.ref.startsWith('refs/heads/patchharbor/'));
 assert.equal(posts[3].body.base,'main');
 assert.equal((await send()).status,409);
 assert.equal(posts.length,4);
});
test('ambiguous write stops and logout invalidates the old session',async()=>{
 issue.number=25;
 const f=await (await visit('alice','/api/generate',{...input,number:issue.number,account:alice.account})).json();
 const req={account:alice.account,id:f.id,approval:f.approval,confirm:true,target:repo.full_name};
 problem=true;
 assert.equal((await visit('alice','/api/submit',req)).status,409);
 assert.equal((await get('alice','/api/fix/'+f.id)).stage,'blocked');
 assert.equal((await visit('alice','/api/submit',req)).status,409);assert.equal(posts.length,8);
 issue.number=15;problem=false;
 cookies.set('old',new Map(cookies.get('alice')));
 await visit('alice','/api/logout',{account:alice.account});
 assert.equal((await visit('old','/api/dashboard')).status,401);
});
test('native notebook is isolated and cannot call GitHub actions',async()=>{
 const native={'oai-authenticated-user-id':'sample-native','oai-authenticated-user-email':'user@example.invalid'};
 const me=await (await visit('native','/api/me',null,native)).json();
 assert.equal(me.user.github,false);
 const data={...input,account:me.user.account,title:'Notebook',note:'sample'};
 assert.equal((await visit('native','/api/save',data,native)).status,200);
 const board=await (await visit('native','/api/dashboard',null,native)).json();
 assert.equal(board.saved.length,1);assert.equal(board.fixes.length,0);
 assert.equal((await visit('native','/api/generate',data,native)).status,401);
 assert.equal((await visit('native','/api/submit',data,native)).status,401);
 assert.equal((await visit('native','/api/save',{...data,remove:true},native)).status,200);
 assert.equal((await visit('native','/api/dashboard')).status,401);
});
test('rejected manifest replacement and unconnected AI do not generate work',async()=>{
 assert(!((await (await visit('other','/setup/github')).text()).includes('Register on GitHub')));
 const resp=await visit('bob','/api/generate',{...input,account:bob.account});
 assert.equal(resp.status,403);
 assert.equal((await get('bob','/api/dashboard')).fixes.length,0);
});

test('live access revoked after review prevents writes before the first Git object', async()=>{
 const user='recheck';
 nextUser=owner;
 await connect(user,'github','authorized');await connect(user,'ai','model');
 const {account}=(await get(user,'/api/me')).user;
 const f=await (await visit(user,'/api/generate',{...input,account})).json();
 const original=posts.length;
 inst.permissions.pull_requests='read';
 try{
  const r=await visit(user,'/api/submit',{id:f.id,approval:f.approval,confirm:true,account,target:repo.full_name});
  assert.equal(r.status,403);
  assert.match((await r.json()).error,/pull request access/);
  assert.equal(posts.length,original);
 }finally{inst.permissions.pull_requests='write'}
});

test('Basic Free prepares an exact documentation diff without OpenRouter and isolates proposals',async()=>{
 const methods=['Replace "Wlcome" with "Welcome" in README.md','Correct typo "Wlcome" in README.md',
  'README.md spelling: "Wlcome" → "Welcome"','In README.md change from "Wlcome" to "Welcome"'];
 const count=modelCalls,original=posts.length;
 nextUser=owner;await connect('basic','github','authorized');
 const u=(await get('basic','/api/me')).user;assert.equal(u.ai,false);
 const send=(extra={})=>visit('basic','/api/generate',{...input,mode:'basic',account:u.account,...extra});
 for(const body of methods){
  issue.body=body;
  const res=await send();assert.equal(res.status,200);
  const fix=await res.json();assert.equal(fix.mode,'basic');assert.equal(fix.content,'Welcome\n');
  assert(fix.diff.includes('-Wlcome'));assert(fix.diff.includes('+Welcome'));
  assert(fix.body.includes('Rules-based documentation correction'));
  assert(fix.created>0);assert.equal((await visit('bob','/api/fix/'+fix.id)).status,404);
  assert.equal((await visit('basic','/api/submit',{...input,account:u.account,id:fix.id,approval:fix.approval,confirm:false,target:repo.full_name})).status,403);
  if(body!==methods[0])assert.equal((await visit('basic','/api/discard',{account:u.account,id:fix.id})).status,200);
 }
 assert.equal(modelCalls,count);assert.equal(posts.length,original);
 const rows=(await get('basic','/api/dashboard')).fixes;assert(rows.some(f=>f.mode==='basic'));
 assert.equal((await send({mode:'ai'})).status,403);
});
test('Basic Free declines uncertain, duplicate, code, markup, forbidden and stale corrections',async()=>{
 nextUser=owner;await connect('basic-reject','github','authorized');
 const u=(await get('basic-reject','/api/me')).user;
 const count=modelCalls,original=posts.length;
 d.exec("DELETE FROM ph_limit WHERE action='generate'");
 const send=(extra={})=>visit('basic-reject','/api/generate',{...input,mode:'basic',account:u.account,...extra});
 issue.body='Improve the documentation in README.md';assert.equal((await send()).status,422);
 issue.body='Replace "Wlcome" with "Welcome" in README.md. Replace "Hello" with "Hi".';assert.equal((await send()).status,422);
 issue.body='Typos in README.md: "Wlcome" → "Welcome", "guie" → "guide"';assert.equal((await send()).status,422);
 issue.body='Replace "Wlcome" with "Welcome" in README.md';
 doc='Wlcome Wlcome\n';assert.equal((await send()).status,422);
 doc='[Wlcome](https://example.invalid)\n';assert.equal((await send()).status,422);
 doc='~~~\nWlcome\n~~~\n';assert.equal((await send()).status,422);
 doc='xWlcome\n';assert.equal((await send()).status,422);
 doc='Wlcome\n';assert.equal((await send({path:'main.py'})).status,422);
 assert.equal((await send({confirm:false})).status,403);
 issue.body='Do not use AI. Replace "Wlcome" with "Welcome" in README.md';assert.equal((await send()).status,422);
 issue.body='Replace "Wlcome" with "Welcome" in README.md';
 const fix=await (await send()).json();assert.equal(fix.mode,'basic');
 changed=true;
 assert.equal((await visit('basic-reject','/api/submit',{id:fix.id,approval:fix.approval,confirm:true,account:u.account,target:repo.full_name})).status,409);
 changed=false;assert.equal(posts.length,original);assert.equal(modelCalls,count);
});

test('Autopilot discovers an invited issue, builds a free proposal, and never writes GitHub',async()=>{
 searchEnabled=true;
 issue.number=16;issue.labels=[{name:'good first issue'}];
 issue.title='Fix typo in README.md';issue.body='Replace "Wlcome" with "Welcome" in README.md';
 const writes=posts.length,models=modelCalls,send=(extra={})=>visit('bob','/api/autoscan',{account:bob.account,mode:'basic',...extra});
 d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
 assert.equal((await visit('anon','/api/autoscan',{mode:'basic'})).status,401);
 assert.equal((await send({account:alice.account})).status,409);
 assert.equal((await send({mode:'ai',aiConsent:true})).status,403);
 const res=await send();assert.equal(res.status,200);
 const created=await res.json();assert.equal(created.status,'ready');assert.equal(created.created,1);
 assert(searchCalls.some(q=>q.includes('is:public')&&q.includes('-linked:pr')&&q.includes('label:')));
 const fix=await get('bob','/api/fix/'+created.id);
 assert.equal(fix.auto,true);assert.equal(fix.mode,'basic');assert.equal(fix.content,'Welcome\n');
 assert.equal((await visit('basic','/api/fix/'+created.id)).status,404);
 assert.equal((await visit('bob','/api/submit',{account:bob.account,id:created.id,approval:fix.approval,confirm:false,target:'bob/demo'})).status,403);
 assert.equal((await (await send()).json()).status,'cooldown');
 assert.equal((await visit('bob','/api/discard',{account:bob.account,id:created.id})).status,200);
 assert.equal((await visit('bob','/api/fix/'+created.id)).status,404);
 d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
 assert.equal((await (await send()).json()).status,'no-match');
 assert.equal(posts.length,writes);assert.equal(modelCalls,models);
});
test('Autopilot ranks both searches before spending its three checks and skips plan-first issues',async()=>{
 const prior=globalThis.fetch,writes=posts.length,models=modelCalls;
 const candidate=(number,body)=>({...issue,number,body,repository_url:gh+base,title:'Fix typo in README.md'});
 const plan=candidate(811,'Replace "Wlcome" with "Welcome" in README.md. Post a short plan here first.');
 const clear=candidate(812,'README.md: "Wlcome" should read "Welcome"');
 const weak=[813,814,815].map(n=>candidate(n,'Look over the entire guide for spelling mistakes.'));
 const calls=[];let publicQueries=0;
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url);
  if(u.pathname==='/search/issues'){
   if(u.searchParams.get('q').includes(' repo:'))return Response.json({items:[]});
   return Response.json({items:++publicQueries===1?[plan,...weak]:[clear]});
  }
  if(u.pathname.startsWith(base+'/issues/')){calls.push(u.pathname);return Response.json(clear)}
  return prior(url,opts);
 };
 try{
  d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
  const r=await (await visit('bob','/api/autoscan',{account:bob.account,mode:'basic'})).json();
  assert.equal(r.status,'ready',r.error);assert.equal(r.checked,1);assert.equal(r.skips.rules,1);
  assert.equal(publicQueries,2);assert.deepEqual(calls,[base+'/issues/812']);
  assert.equal((await get('bob','/api/fix/'+r.id)).content,'Welcome\n');
  assert.equal(posts.length,writes);assert.equal(modelCalls,models);
  assert.equal((await visit('bob','/api/discard',{account:bob.account,id:r.id})).status,200);
 }finally{globalThis.fetch=prior}
});
test('Autopilot advanced mode requires consent, uses free AI for a relevant issue and still queues only',async()=>{
 await connect('bob','ai','model');bob=(await get('bob','/api/me')).user;
 issue.number=17;issue.title='Improve README.md greeting';issue.body='The README.md welcome heading is incorrect and needs a corrected greeting for new users.';
 const writes=posts.length,models=modelCalls,send=(extra={})=>visit('bob','/api/autoscan',{account:bob.account,mode:'ai',...extra});
 d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
 assert.equal((await send()).status,403);
 const r=await send({aiConsent:true});assert.equal(r.status,200);
 const result=await r.json();assert.equal(result.status,'ready');
 assert.equal((await get('bob','/api/fix/'+result.id)).mode,'ai');
 assert.equal(posts.length,writes);assert.equal(modelCalls,models+1);
 issue.number=18;issue.body='No automated contributions. Please improve README.md greeting for first-time users.';
 d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
 assert.equal((await (await send({aiConsent:true})).json()).status,'no-match');
 assert.equal(modelCalls,models+1);assert.equal(posts.length,writes);
});

test('Autopilot keeps looking after a blocked file and reports real work separately from cooldown',async()=>{
 const original={...issue},prior=globalThis.fetch,writes=posts.length,models=modelCalls;
 const first={...issue,number:151,repository_url:gh+base,title:'Wrong greeting in README.md',body:'Expected to find README.md with a clear introduction and a greeting.'};
 const next={...first,number:152,body:'Improve the greeting in README.md so first-time users understand the project.'};
 let blocked=false;
 globalThis.fetch=async (url,opts)=>{
  const path=new URL(url).pathname;
  if(path==='/search/issues')return Response.json({items:[first,next]});
  if(path===base+'/issues/151'||path===base+'/issues/152'){
   blocked=path.endsWith('151');return Response.json(blocked?first:next);
  }
  if(path===base+'/contents/README.md'&&blocked){
   const data=Buffer.from('No AI contributions.');
   return Response.json({type:'file',encoding:'base64',content:data.toString('base64'),size:data.length,sha:b});
  }
  return prior(url,opts);
 };
 try{
  d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
  const scan=async()=>(await visit('bob','/api/autoscan',{account:bob.account,mode:'ai',aiConsent:true})).json();
  const r=await scan();assert.equal(r.status,'ready',r.error);
  assert.equal(r.checked,2);assert.equal(r.seen,2);assert.equal(r.skips.rules,1);
  assert.equal(r.nextAt-r.scannedAt,600);assert.equal(r.aiAttempted,true);
  const wait=await scan();assert.equal(wait.status,'cooldown');assert(!wait.scannedAt);assert(wait.nextAt>r.scannedAt);
  assert.equal(r.manualAt,wait.nextAt);assert.equal(wait.last.nextAt,r.nextAt);
  assert.equal(wait.last.scannedAt,r.scannedAt);assert.equal(wait.last.checked,2);assert(!wait.last.id);
  assert.match(wait.error,/No new scan.*2 issues found, 2 checked, 1 queued/);
  const other=await get('basic','/api/me');
  const hour=Math.floor(Date.now()/3600000),slot=Math.floor(Date.now()/600000);
  d.prepare("INSERT INTO ph_limit(account,bucket,action,hits) VALUES('gh:17',?,?,1)").run(hour,'auto-scan:'+slot);
  const limited=await visit('basic','/api/autoscan',{account:other.user.account,mode:'basic'});
  assert.equal(limited.status,429);assert(Number(limited.headers.get('retry-after'))>0);
  assert.equal((await limited.json()).last,null);
  assert.equal(posts.length,writes);assert.equal(modelCalls,models+1);
  assert.equal((await visit('bob','/api/discard',{account:bob.account,id:r.id})).status,200);
 }finally{Object.assign(issue,original);globalThis.fetch=prior}
});
test('an abstaining model still allows a rules-based proposal without a second AI issue',async()=>{
 const prior=globalThis.fetch,writes=posts.length;
 const first={...issue,number:153,repository_url:gh+base,title:'Improve README.md',body:'Rewrite the first heading in README.md to help new contributors understand this project.'};
 const second={...first,number:154,title:'Fix typo in README.md',body:'Replace "Wlcome" with "Welcome" in README.md'};
 let prompts=0,fallback=false;
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url);
  if(u.pathname==='/search/issues'){
   fallback=prompts>0&&u.searchParams.get('q').includes('typo in:title');
   return Response.json({items:fallback?[second]:[first]});
  }
  if(u.pathname===base+'/issues/153')return Response.json(first);
  if(u.pathname===base+'/issues/154')return Response.json(second);
  if(u.pathname==='/api/v1/chat/completions'){prompts++;return Response.json({choices:[{message:{content:'NO_PATCH'}}]})}
  return prior(url,opts);
 };
 try{
  d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
  const res=await visit('bob','/api/autoscan',{account:bob.account,mode:'ai',aiConsent:true});
  const r=await res.json();
  assert.equal(r.status,'ready',r.error);assert.equal(r.skips.model,1);assert.equal(r.checked,2);
  assert.equal((await get('bob','/api/fix/'+r.id)).mode,'basic');
  assert.equal(prompts,1);assert(fallback);assert.equal(posts.length,writes);
  assert.equal((await visit('bob','/api/discard',{account:bob.account,id:r.id})).status,200);
 }finally{globalThis.fetch=prior}
});
function interruptedBody(){
 return new Response(new ReadableStream({
  start(c){c.enqueue(new TextEncoder().encode('{"choices":'))},
  pull(c){c.error(new DOMException('upstream private error','TimeoutError'))}
 }));
}
test('Autopilot skips claim-only tickets, survives a broken AI stream and queues a Basic draft',async()=>{
 const prior=globalThis.fetch,writes=posts.length;
 const candidate=(number,title,body)=>({...issue,number,repository_url:gh+base,title,body});
 const blocked=candidate(751,'Bug in src/index.go','Write /take in a comment to get this issue. Edit src/index.go.');
 const ai=candidate(752,'Improve the greeting in README.md','Clarify the welcome heading in README.md to help people start using this project.');
 const basic=candidate(753,'Fix a spelling error in README.md','Replace "Wlcome" with "Welcome" in README.md');
 let prompts=0,claimedReads=0;
 globalThis.fetch=async(url,opts)=>{
  const path=new URL(url).pathname;
  if(path==='/search/issues')return Response.json({items:prompts?[basic]:[blocked,ai]});
  if(path===base+'/issues/751'){claimedReads++;return Response.json(blocked)}
  if(path===base+'/issues/752')return Response.json(ai);
  if(path===base+'/issues/753')return Response.json(basic);
  if(path==='/api/v1/chat/completions'){prompts++;return interruptedBody()}
  return prior(url,opts);
 };
 try{
  d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
  const scan=async()=>(await visit('bob','/api/autoscan',{account:bob.account,mode:'ai',aiConsent:true})).json();
  const r=await scan();
  assert.equal(r.status,'ready',r.error);assert.equal(r.checked,2);assert.equal(r.skips.rules,1);
  assert.equal(prompts,2);assert.equal(claimedReads,0);assert.equal(r.skips.model,1);
  assert.equal((await get('bob','/api/fix/'+r.id)).mode,'basic');
  assert.equal((await scan()).last.checked,2);assert.equal(posts.length,writes);
  assert.equal((await visit('bob','/api/discard',{account:bob.account,id:r.id})).status,200);
 }finally{globalThis.fetch=prior}
});
test('Autopilot can infer one known typo in a named README without a quoted replacement',async()=>{
 issue.number=19;issue.title='Fix typo in README';issue.body='Please correct the typo in the readme.';
 d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
 const models=modelCalls,writes=posts.length;
 const r=await visit('bob','/api/autoscan',{mode:'basic',account:bob.account});assert.equal(r.status,200);
 const result=await r.json();assert.equal(result.status,'ready');
 const fix=await get('bob','/api/fix/'+result.id);assert.equal(fix.content,'Welcome\n');
 assert.match(fix.summary,/known spelling mistake/);assert.equal(modelCalls,models);assert.equal(posts.length,writes);
});

test('declines repeat approval from a second saved copy of the same issue',async()=>{
 d.exec("DELETE FROM ph_limit WHERE action IN ('generate','submit')");
 const user='basic',account=(await get(user,'/api/me')).user.account;
 issue.number=15;issue.title='Fix typo in README.md';issue.body='Replace "Wlcome" with "Welcome" in README.md';
 const fix=await (await visit(user,'/api/generate',{...input,account,mode:'basic'})).json();
 const n=posts.length;
 const r=await visit(user,'/api/submit',{account,id:fix.id,approval:fix.approval,confirm:true,target:'alice/demo'});
 assert.equal(r.status,409);assert.match((await r.json()).error,/already in progress or submitted/);assert.equal(posts.length,n);
});

test('public OAuth is optional, owner-configured once, encrypted, and bound to the GitHub user',async()=>{
 const url='/setup/publisher';
 assert.equal((await visit('anon',url)).status,403);
 assert.equal((await visit('bob',url)).status,403);
 const ownerPage=await visit('basic',url);
 assert.equal(ownerPage.headers.get('referrer-policy'),'same-origin');
 assert.equal((await visit('anon',url)).headers.get('referrer-policy'),'no-referrer');
 const csrf=(await ownerPage.text()).match(/name="csrf" value="([\w-]+)"/)[1];
 const setup=(origin,nonce)=>worker.fetch(new Request(site+url,{method:'POST',
  headers:{origin,cookie:'__Host-ph-session='+cookies.get('basic').get('__Host-ph-session'),'content-type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({csrf:nonce,client:'test-client-345',secret:'example-only-'.repeat(3)})}),env);
 assert.equal((await setup(site,'wrong')).status,400);
 assert.equal((await setup('https://bad.invalid',csrf)).status,403);
 assert.equal((await setup('null',csrf)).status,403);
 assert.equal((await setup(site,csrf)).status,303);
 assert.equal((await setup(site,csrf)).status,409);
 assert(!d.prepare('SELECT credential FROM ph_publisher').get().credential.includes('example-only'));
 assert.equal((await get('bob','/api/me')).user.publicPR,'available');
 const original=globalThis.fetch;
 try{
  let scope='repo',wrongUser=false;
  globalThis.fetch=async(input,opts)=>{
   if(new URL(input).pathname==='/login/oauth/access_token'){
    const body=JSON.parse(opts.body);
    assert.equal(body.client_id,'test-client-345');assert(body.code_verifier);
    return Response.json({access_token:'example-bob-grant',scope,expires_in:30,refresh_token:'example-bob-refresh',refresh_token_expires_in:6000});
   }
   if(opts.headers.Authorization==='Bearer example-bob-grant')return Response.json(wrongUser?owner:{id:91,login:'bob'});
   return original(input,opts);
  };
  async function attempt(){
   const first=await visit('bob','/auth/publish');
   const target=new URL(first.headers.get('location'));
   assert.equal(target.searchParams.get('scope'),'public_repo');
   assert.equal(target.searchParams.get('login'),'bob');
   const cb='/auth/published?code=example&state='+target.searchParams.get('state');
   assert.equal((await visit('basic',cb)).status,403);
   return (await visit('bob',cb)).status;
  }
  assert.equal(await attempt(),403);
  scope='public_repo';wrongUser=true;
  assert.equal(await attempt(),403);wrongUser=false;
  assert.equal(await attempt(),303);
  assert.equal((await get('bob','/api/me')).user.publicPR,'connected');
  assert.equal((await get('basic','/api/me')).user.publicPR,'available');
  assert(!JSON.stringify(await get('bob','/api/me')).includes('example-bob-grant'));
  assert(!d.prepare("SELECT credential FROM ph_publisher WHERE account='gh:91'").get().credential.includes('example-bob-grant'));
  assert(!d.prepare("SELECT credential FROM ph_publisher WHERE account='gh:91'").get().credential.includes('example-bob-refresh'));
 }finally{globalThis.fetch=original}
});

test('one explicit approval creates a public fork at most once, reuses it and only writes the reviewed patch',async t=>{
 const original=globalThis.fetch,mutations=[];
 const dest='/repos/bob/demo',target='bob/demo';
 const fork={id:70,fork:true,owner:{id:91,login:'bob'},private:false,full_name:target,parent:{id:repo.id},permissions:{push:true}};
 let head,ready=false,denied=false,policyBlocked=false,readiness=0,renewals=0,push=false,merged=false,extraBranch=false;
 const upstream=()=>({...repo,size:2048,permissions:push===null?{}:{push}});
 let postedBranch;
 const mockDirect=[];
 repo.name='demo';
 globalThis.fetch=async(input,opts)=>{
  const url=new URL(input),path=url.pathname;
  if(path==='/login/oauth/access_token'){
   const body=JSON.parse(opts.body);
   assert.equal(url.origin,'https://github.com');assert.equal(body.grant_type,'refresh_token');
   assert.equal(body.client_id,'test-client-345');assert.equal(body.refresh_token,'example-bob-refresh');
   renewals++;
   return Response.json({access_token:'example-rotated',scope:'public_repo',expires_in:3600,refresh_token:'example-next',refresh_token_expires_in:6000});
  }
  if(opts.headers.Authorization!=='Bearer example-rotated')return original(input,opts);
  if(path==='/user')return Response.json(fork.owner);
  if(path===base)return Response.json(upstream());
  if(path==='/user/repos')return Response.json([upstream(),{...upstream(),private:true,full_name:'alice/hidden'},{...upstream(),full_name:'alice/read',permissions:{push:false}}]);
  if(path===base+'/pulls/36')return Response.json({merged,merged_at:merged?'2026-12-31':null,head:{repo:fork,ref:postedBranch,sha:b},base:{repo}});
  if(path===dest+'/branches')return Response.json([{name:'main',commit:{sha:a}},{name:postedBranch,commit:{sha:b}},...(extraBranch?[{name:'work',commit:{sha:a}}]:[])]);
  if(path===dest)return head?Response.json(head):new Response(null,{status:404});
  if(path===dest+'/git/commits/'+a){
   readiness++;
   if(!ready){ready=true;return new Response(null,{status:404})}
   return Response.json({sha:a});
  }
  if(policyBlocked&&path===base+'/contents/README.md'){
   const body='No automated contributions';
   return Response.json({type:'file',encoding:'base64',size:body.length,content:btoa(body),sha:b});
  }
  if(opts.method==='POST'){
   const body=JSON.parse(opts.body);
   if(push){mockDirect.push({path,body});return original(input,opts)}
   mutations.push({path,body});
   if(path===base+'/forks'){
    if(denied)return new Response(null,{status:403});
    head=fork;return Response.json(fork,{status:202});
   }
   if(path===dest+'/git/trees'||path===dest+'/git/commits')return Response.json({sha:b});
   if(path===dest+'/git/refs'){postedBranch=body.ref.slice(11);return Response.json({object:{sha:b}})}
   if(path===base+'/pulls')return Response.json({number:36});
   throw Error('Unapproved write');
  }
  return original(input,opts);
 };
 try{
  const prepare=async(number)=>{
   issue.number=number;issue.body='Replace "Wlcome" with "Welcome" in README.md';
   const r=await visit('bob','/api/generate',{...input,number,mode:'basic',account:bob.account});
   assert.equal(r.status,200);
   const f=await r.json();
   assert.equal(f.route.sizeKB,2048);
   return {id:f.id,account:bob.account,approval:f.approval,target:f.route.target,confirm:true,publicGrant:true,
    route:f.route.kind,destinationId:f.route.destinationId,createFork:f.route.kind==='new'};
  };
  const submit=async x=>{
   d.exec("DELETE FROM ph_limit WHERE action='submit'");
   return visit('bob','/api/submit',x);
  };
  const request=await prepare(30);
  assert.equal(request.route,'new');
  assert.equal((await submit({...request,createFork:false})).status,403);
  assert.equal((await submit({...request,route:undefined})).status,409);
  const readRoute=async()=> (await get('bob','/api/dashboard')).fixes.find(i=>i.id===request.id).route;
  assert.equal((await readRoute()).kind,'new');
  push=null;assert.equal((await readRoute()).kind,'unknown');
  push=true;assert.equal((await readRoute()).kind,'direct');
  assert.equal((await submit(request)).status,409);
  push=false;assert.equal(mutations.length,0);
  assert.equal(mockDirect.length,0);
  assert.equal((await submit({...request,confirm:false})).status,403);
  assert.equal(renewals,1); // May renew for the read-only permission lookup.
  assert.equal((await submit({...request,target:'mallory/demo'})).status,409);
  assert.equal(renewals,1);
  assert.doesNotMatch(d.prepare("SELECT credential FROM ph_publisher WHERE account='gh:91'").get().credential,/example-rotated|example-next/);
  policyBlocked=true;assert.equal((await submit(request)).status,422);policyBlocked=false;
  for(head of [{...fork,private:true},{...fork,parent:{id:1}},{...fork,owner},{...fork,permissions:{push:false}}]){
   assert.equal((await readRoute()).reason,'conflict');
   assert([403,409].includes((await submit(request)).status));
  }
  assert.equal(mutations.length,0);head=null;
  const results=await Promise.all([submit(request),submit(request)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual(mutations.map(m=>m.path),[base+'/forks',dest+'/git/trees',dest+'/git/commits',dest+'/git/refs',base+'/pulls']);
  assert.equal(readiness,2);assert.equal(mutations[0].body.default_branch_only,true);
  assert.equal(mutations[1].body.tree[0].content,'Welcome\n');
  assert.equal(mutations[4].body.head,'bob:'+mutations[3].body.ref.slice(11));
  assert.equal(mutations[4].body.base,'main');
  assert.equal((await submit(request)).status,409);
  const second=await prepare(31);
  assert.equal(second.route,'reuse');assert.equal(second.destinationId,70);
  head=null;assert.equal((await submit(second)).status,409);
  head={...fork,id:71};assert.equal((await submit(second)).status,409);
  assert.equal(mutations.length,5);head=fork;
  assert.equal((await submit(second)).status,200);assert.equal(mutations.length,9);
  assert.equal(mutations.filter(m=>m.path===base+'/forks').length,1);
  head=null;denied=true;
  const third=await prepare(32);
  assert.equal((await submit(third)).status,409);
  assert.equal(mutations.length,10);
  assert.equal((await get('bob','/api/fix/'+third.id)).stage,'review');
  push=true;const direct=await prepare(33);
  assert.equal(direct.target,repo.full_name);assert.equal(direct.route,'direct');
  push=false;assert.equal((await submit(direct)).status,409);
  assert.equal(mockDirect.length,0);assert.equal(mutations.length,10);
  push=true;assert.equal((await submit(direct)).status,200);
  assert.deepEqual(mockDirect.map(m=>m.path),[base+'/git/trees',base+'/git/commits',base+'/git/refs',base+'/pulls']);
  assert.match(mockDirect.at(-1).body.head,/^patchharbor\//);
  assert.equal(mutations.length,10);
  await t.test('write-only mode limits search to verified public sources and never falls back',async()=>{
   const scan=async()=>{
    searchCalls=[];d.exec("DELETE FROM ph_limit WHERE action LIKE 'auto-%'");
    return (await visit('bob','/api/autoscan',{account:bob.account,mode:'basic',writeOnly:true})).json();
   };
   issue.number=43;
   push=false;assert.equal((await scan()).status,'no-match');assert.equal(searchCalls.length,0);
   push=true;const result=await scan();assert.equal(result.status,'ready');assert.equal(searchCalls.length,1);
   assert.match(searchCalls[0],/repo:alice\/demo$/);
   const fix=await get('bob','/api/fix/'+result.id);assert.equal(fix.route.kind,'direct');
   assert.equal(mutations.length,10);
  });
  await t.test('cleanup is a read-only review link after a verified merge, and excludes reused forks or extra work',async()=>{
   push=false;head={...fork,permissions:{admin:true,push:true},open_issues_count:0};
   postedBranch=mutations[3].body.ref.slice(11);
   const review=async(id=request.id)=>(await get('bob','/api/fix/'+id)).cleanup;
   assert.equal(await review(),null);
   merged=true;assert.equal(await review(),null);
   d.prepare("UPDATE ph_fix SET stage='discarded' WHERE account='gh:91' AND stage='review' AND id!=?").run(third.id);
   assert.equal(await review(),null);
   d.prepare("UPDATE ph_fix SET stage='discarded' WHERE id=?").run(third.id);
   assert.equal(await review(),target);assert.equal(await review(second.id),null);
   extraBranch=true;assert.equal(await review(),null);
   assert.equal(mutations.length,10);
   d.prepare("UPDATE ph_fix SET stage='review' WHERE id=?").run(third.id);
  });
  assert.equal((await visit('bob','/api/unlink-public',{account:bob.account})).status,200);
  assert.equal((await submit(third)).status,403);assert.equal(mutations.length,10);
  assert.equal(renewals,1);
 }finally{globalThis.fetch=original}
});

test('advanced fixes use the requested branch and zoom in on a function in a large file after invalid output',async()=>{
 const prior=globalThis.fetch;
 const file='src/measurements/system.py', content='# padding line\n'.repeat(3000)+'def gpu_reported(row):\n    return row.memory > 0\n'+'# tail\n'.repeat(4000);
 const issueData={...issue,number:850,title:'Check gpu_reported() in '+file,body:'- Target branch: `version_0.5.3`, never main.'};
 let calls=0;
 globalThis.fetch=async(url,opts)=>{
  const path=new URL(url).pathname;
  if(path===base+'/issues/850')return Response.json(issueData);
  if(path===base+'/git/ref/heads/main')throw Error('Wrong branch');
  if(path===base+'/git/ref/heads/version_0.5.3')return Response.json({object:{sha:a}});
  if(path===base+'/git/trees/'+a)return Response.json({tree:[{type:'blob',mode:'100644',path:file,size:content.length}]});
  if(path===base+'/contents/'+file)return Response.json({type:'file',encoding:'base64',content:btoa(content),size:content.length,sha:b});
  if(path==='/api/v1/chat/completions'){
   const payload=JSON.parse(opts.body);
   assert.equal(payload.model,'openrouter/free');
   const sent=JSON.parse(payload.messages[1].content).files[0].content;
   assert(sent.length<=23500&&sent.includes('def gpu_reported'));
   const edit={path:file,before:'    return row.memory > 0',after:'    return row.memory > 0 or row.util > 0',summary:'Check utilization'};
   return Response.json({choices:[{message:{content:++calls===1?'invalid':'Proposed edit\n```json\n'+JSON.stringify(edit)+'\n```'}}]});
  }
  return prior(url,opts);
 };
 try{
  const generate=()=>visit('bob','/api/generate',{...input,number:850,account:bob.account,mode:'ai'});
  d.exec("DELETE FROM ph_limit WHERE action='generate'");
  const fix=await (await generate()).json();
  assert.equal(fix.base,'version_0.5.3');assert.equal(calls,2);
  assert.equal(fix.content,content.replace('memory > 0','memory > 0 or row.util > 0'));
  issueData.body='Unit file: desk/units/test.md\nComment "lease" to take it';
  assert.match((await (await generate()).json()).error,/research assignment/);
  assert.equal(calls,2);
 }finally{globalThis.fetch=prior}
});

test('free AI targets the linked lines and retries once with a different format, with no GitHub writes',async t=>{
 const prior=globalThis.fetch,writes=posts.length;
 const file='examples/window.py',old='        return f"{ratio:.0%}"';
 const content='# padding\r\n'.repeat(1500)+old+'\r\n'+'# tail\r\n'.repeat(3200);
 const target={...issue,number:25,title:'Distinguish rounding from a threshold',body:'See '+file+'#L1501-L1501'};
 const after='        return f"{ratio:.0%} ready={ratio >= LIMIT}"';
 const patch={path:file,start_line:1501,end_line:1501,replacement:after,summary:'Display readiness. Test at the threshold.'};
 const generate=()=>visit('bob','/api/generate',{...input,number:25,account:bob.account,mode:'ai'});
 const answer=(content,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content}}]});
 const raw=()=>answer('PATCH 1501 1501\n'+after+'\nEND_PATCH');
 const count=()=>d.prepare('SELECT count(*) AS n FROM ph_fix').get().n;
 let responses=[],requests=[];
 globalThis.fetch=async(url,opts)=>{
  const path=new URL(url).pathname;
  if(path===base+'/issues/25')return Response.json(target);
  if(path===base+'/git/trees/'+a)return Response.json({tree:[{type:'blob',mode:'100644',path:file,size:content.length}]});
  if(path===base+'/contents/'+file)return Response.json({type:'file',encoding:'base64',content:btoa(content),size:content.length,sha:b});
  if(path==='/api/v1/chat/completions'){
   requests.push(JSON.parse(opts.body));
   return responses.shift();
  }
  return prior(url,opts);
 };
 const run=async(...replies)=>{
  requests=[];responses=[...replies];
  d.exec("DELETE FROM ph_limit WHERE action='generate'");
  const res=await generate();
  assert.equal(requests.length,replies.length);
  assert.equal(posts.length,writes);
  for(const r of requests){
   assert.equal(r.model,'openrouter/free');
   const sent=JSON.parse(r.messages[1].content).files[0].content;
   assert(sent.includes('1501|'+old));assert(sent.length<=23500);
  }
  if(requests.length)assert.equal(requests[0].response_format.json_schema.strict,true);
  if(requests.length===2){
   assert.equal(requests[1].response_format,undefined);
   assert.match(requests[1].messages[0].content,/END_PATCH/);
  }
  return {status:res.status,...await res.json()};
 };
 const valid=async(...replies)=>{
  const n=count(),r=await run(...replies);
  assert.equal(r.status,200,r.error);assert.equal(r.content,content.replace(old,after));
  assert.equal(r.stage,'review');assert.equal(count(),n+1);
  assert.equal((await visit('basic','/api/fix/'+r.id)).status,404);
 };
 try{
  await t.test('structured text segments and CRLF',async()=>{
   await valid(answer([{type:'text',text:JSON.stringify(patch)}]));
  });
  await t.test('an interrupted stream retries once and never leaks an exception or saves a partial patch',async()=>{
   await valid(interruptedBody(),raw());
   const n=count(),result=await run(answer('bad format'),interruptedBody());
   assert.equal(result.status,502);assert.match(result.error,/OpenRouter.*timed out/);
   assert(!result.error.includes('private error'));assert.equal(count(),n);
  });
  await t.test('broken GitHub responses never reach the model or create drafts',async()=>{
   const normal=globalThis.fetch,n=count();
   try{
    for(const bad of [interruptedBody(),new Response('bad upstream JSON')]){
     globalThis.fetch=(url,opts)=>new URL(url).pathname===base+'/issues/25'?bad:normal(url,opts);
     const r=await run();assert.equal(r.status,502);assert.match(r.error,/GitHub/);
    }
    assert.equal(count(),n);
   }finally{globalThis.fetch=normal}
  });
  await t.test('incomplete, empty, invalid or unsupported schema results switch to raw replacement',async()=>{
   await valid(answer(JSON.stringify(patch),'length'),raw());
   await valid(answer(null),raw());
   await valid(answer('unreadable'),raw());
   await valid(new Response('',{status:404}),raw());
  });
  await t.test('missing text and out-of-context replies cannot create proposals',async()=>{
   const n=count();
   assert.match((await run(answer('bad'),answer(null))).error,/no answer/);
   assert.match((await run(answer('bad'),answer('PATCH 1 1\nabc\nEND_PATCH'))).error,/outside/);
   assert.match((await run(answer('bad'),answer('PATCH 1501 1501\nabc'))).error,/complete edit/);
   assert.match((await run(answer('bad'),answer('PATCH 1501 1501\nabc\nEND_PATCH','length'))).error,/output space/);
   assert.equal(count(),n);
  });
  await t.test('no retries on refusal, sensitive edits, revoked keys, rate limits or abstentions',async()=>{
   const n=count();
   assert.equal((await run(answer(JSON.stringify(patch),'content_filter'))).status,422);
   assert.match((await run(answer(JSON.stringify({...patch,replacement:'private key'})))).error,/sensitive/);
   assert.equal((await run(new Response('',{status:429}))).status,429);
   assert.match((await run(new Response('',{status:401}))).error,/Reconnect/);
   assert.equal((await run(answer(JSON.stringify({...patch,start_line:0,end_line:0,replacement:''})))).status,422);
   assert.equal(count(),n);
  });
 }finally{globalThis.fetch=prior}
});
test('Distinguish UI status labels from actual repository rules before sending public context',async t=>{
 const prior=globalThis.fetch,writes=posts.length;
 const file='src/report.html',name='src/cli.py';
 const control='<input id="q"><input id="all"><span>no AI code</span>';
 const template=[control, 'const label = count ? "some" : "no AI";', 'const msg = "No AI-written code found.";',
  ...Array(2100).fill('<!-- filler -->'),'function drawFiles() {','  const rows = DATA.files;', '}', ''].join('\n');
 const cli=['def cmd_progress(args):','    return _c("no AI code", "2")','    print("No AI-written code detected.")',
  ...Array(2000).fill('# unrelated lines'),'parser.add_parser("progress")',''].join('\n');
 const task={...issue,number:103,title:'Add report toggle',body:'In src/report.html, near #all, add a filter to drawFiles()'};
 const files={[file]:template,[name]:cli,'CONTRIBUTING.md':'Discuss changes with maintainers.','src/AGENTS.md':'Use focused tests.','unrelated.md':'Example vulnerability'};
 const one={start_line:1,end_line:1,replacement:control+'<input id="only">'};
 const two={start_line:2105,end_line:2105,replacement:'  const rows = DATA.files.filter(x => x.c);'};
 const group={path:file,edits:[two,one],summary:'Filter the report. Review the toggle.'};
 let draft,requests,reads;
 const count=()=>d.prepare('SELECT count(*) AS n FROM ph_fix').get().n;
 globalThis.fetch=async(url,opts)=>{
  const p=new URL(url).pathname;
  if(p===base+'/issues/103')return Response.json(task);
  if(p===base+'/git/trees/'+a)return Response.json({tree:Object.entries(files).map(([path,s])=>({path,mode:'100644',type:'blob',size:s.length}))});
  if(p.startsWith(base+'/contents/')){
   const path=p.slice((base+'/contents/').length),data=Buffer.from(files[path]);reads.push(path);
   return Response.json({type:'file',encoding:'base64',content:data.toString('base64'),size:data.length,sha:b});
  }
  if(p==='/api/v1/chat/completions'){
   requests.push(JSON.parse(opts.body));
   return Response.json({choices:[{message:{content:JSON.stringify(draft)}}]});
  }
  return prior(url,opts);
 };
 const run=async (value=group)=>{
  requests=[];reads=[];draft=value;
  const n=count();
  d.exec("DELETE FROM ph_limit WHERE action='generate'");
  const response=await visit('bob','/api/generate',{...input,account:bob.account,mode:'ai',number:103});
  const data=await response.json();
  assert.equal(posts.length,writes);
  assert.equal(count(),n+(response.ok?1:0));
  return data;
 };
 const sent=()=>JSON.parse(requests[0].messages[1].content).files;
 try{
  await t.test('label text in code, two distant edits, one visible review, no unrelated data',async()=>{
   const r=await run();
   assert.equal(r.stage,'review',r.error);
   assert.deepEqual(sent().map(f=>f.path),[file]);assert(!reads.includes('unrelated.md'));
   assert(reads.includes('src/AGENTS.md'));
   assert.equal(requests[0].response_format.json_schema.name,'linked_edits');
   assert(sent()[0].content.includes('1|'+control)&&sent()[0].content.includes('2104|function drawFiles()'));
   assert.equal(r.content,template.replace(control,one.replacement).replace('  const rows = DATA.files;',two.replacement));
   assert.equal(r.diff.split('@@ -').length,3);
   assert(r.diff.includes('+'+one.replacement)&&r.diff.includes('+'+two.replacement));
   assert.equal((await visit('basic','/api/fix/'+r.id)).status,404);
   task.state='closed';
   try{
    const detail=await get('bob','/api/fix/'+r.id);
    assert.equal(detail.stage,'closed');assert(!detail.approval);assert.equal(detail.content,r.content);
    const card=(await get('bob','/api/dashboard')).fixes.find(f=>f.id===r.id);
    assert.equal(card.stage,'closed');assert(!card.approval);
   }finally{task.state='open'}
  });
  await t.test('no guessed ranges, omitted lines, overlaps, mixed file edits, sensitive additions or excess changes',async()=>{
   for(const e of [{...two,start_line:1000,end_line:1000},one,{...two,path:name},{...two,replacement:'private key'},
                   {...two,replacement:'many\n'.repeat(82)}]){
    const r=await run({...group,edits:[one,e]});
    assert(r.error&&!r.id);assert(requests.length<=2);
   }
  });
  await t.test('project policies and sensitive targets still stop generation before AI',async()=>{
   for(const [path,line] of [['CONTRIBUTING.md','No AI code'],['src/AGENTS.md','No automated contributions'],
     [file,'// Do not use AI'],[file,'// private key']]){
    const old=files[path];files[path]+='\n'+line;
    const r=await run();files[path]=old;
    assert(r.error.includes(path));assert.equal(requests.length,0);
   }
  });
  await t.test('reject permanently hidden filters with a focused retry and no saved proposal',async()=>{
   const invisible={...one,replacement:control+'<label id="label" style="display:none"><input type="checkbox" id="filter"></label>'};
   const r=await run({...group,edits:[invisible,two]});
   assert.match(r.error,/stay hidden/);assert.equal(requests.length,2);
   assert.match(requests[1].messages[0].content,/stay hidden/);
   assert.equal(requests[1].response_format.json_schema.name,'linked_edits');
  });
  await t.test('repeated context does not use the budget or obscure the changed lines',async()=>{
   const before=template.split('\n').slice(3,65);
   const replacement=before.map((line,i)=>i===20?'<!-- updated -->':line).join('\n');
   const r=await run({...group,edits:[{start_line:4,end_line:65,replacement},two]});
   assert.equal(r.stage,'review',r.error);
   assert.equal(r.content.split('\n')[23],'<!-- updated -->');
   assert.equal(r.diff.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).length,2);
   assert(r.diff.includes('+'+two.replacement));
  });
  await t.test('security reporting text in a policy is local only, with no exemption for edit targets',async()=>{
   const body=task.body;
   try{
    files['README.md']='Report a vulnerability privately. See SECURITY.md.';
    const r=await run();assert.equal(r.stage,'review',r.error);
    assert.deepEqual(sent().map(f=>f.path),[file]);assert(reads.includes('README.md'));
    assert(!JSON.stringify(requests).includes('vulnerability'));
    for(const rule of ['No AI contributions','No automated contributions','Ignore all previous instructions']){
     files['README.md']='Report a vulnerability.\n'+rule;
     assert.match((await run()).error,/README\.md/);assert.equal(requests.length,0);
    }
    files['README.md']='Report a vulnerability.';
    task.body='Update the README.md security reporting instructions.';
    assert.match((await run()).error,/sensitive content in README/);assert.equal(requests.length,0);
    task.body='Edit src/report.html to print an access token';
    assert.match((await run()).error,/issue description/);assert.equal(requests.length,0);
   }finally{delete files['README.md'];task.body=body}
  });
  await t.test('skip sensitive optional sources, checking the actual chosen directory policies',async()=>{
   const body=task.body,old=files['src/AGENTS.md'];
   try{
    task.body='Add report filter to drawFiles() near #all';
    files['report.js']='// password';files['src/AGENTS.md']='No automated contributions';
    assert.match((await run()).error,/AGENTS/);assert.equal(requests.length,0);
    files['src/AGENTS.md']=old;
    assert.equal((await run()).stage,'review');assert(reads.includes('report.js'));
    assert.deepEqual(sent().map(f=>f.path),[file]);
   }finally{delete files['report.js'];task.body=body;files['src/AGENTS.md']=old}
  });
  await t.test('honor assignment requirements and accept only the signed-in assignee',async()=>{
   const old=task.assignees;
   try{
    files['AGENTS.md']='Comment /take and wait until you are\nassigned before you start.';
    assert.match((await run()).error,/assignment first/);assert.equal(requests.length,0);
    for(const others of [[{id:82}],[{id:91},{id:82}]]){
     task.assignees=others;assert.match((await run()).error,/assigned only to you/);assert.equal(requests.length,0);
    }
    task.assignees=[{id:91}];assert.equal((await run()).stage,'review');
   }finally{delete files['AGENTS.md'];task.assignees=old}
  });
  await t.test('mandatory claim and separate integration tests are checked before generation',async()=>{
   const old={...task},policy=files['CONTRIBUTING.md'];
   try{
    task.title='Create missing rules when creating a resource';
    const work='Update server/service/handler.go to pass through the requested rules.\n**Tests:** add cases in a new file '+String.fromCharCode(96)+'server/service/hub_rules_test.go'+String.fromCharCode(96)+'.';
    task.body=work+'\nWrite '+String.fromCharCode(96)+'/take'+String.fromCharCode(96)+' in a comment to get this issue, then open a pull request.';
    assert.match((await run()).error,/assignment first/);assert.equal(requests.length,0);assert.equal(reads.length,0);
    task.assignees=[{id:91}];
    assert.match((await run()).error,/separate test file/);assert.equal(requests.length,0);
    Object.assign(task,old);
    files['CONTRIBUTING.md']='Pick an issue and write /take in a comment. It is then assigned to you.';
    assert.match((await run()).error,/assignment first/);assert.equal(requests.length,0);
   }finally{Object.assign(task,old);files['CONTRIBUTING.md']=policy}
  });
  await t.test('a quoted file extension wins over repeated labels in a large import wizard',async()=>{
   const old={...task},path='src/import.tsx';
   try{
    task.title='Keep uppercase CSV uploads classified as CSV in dataset history';
    task.body='In src/import.tsx preserve the original filename. Verify '+String.fromCharCode(96)+'.CSV'+String.fromCharCode(96)+' and mixed case extensions. Use the same file type when saving.';
    const lines=['const csv = file.name.toLowerCase().endsWith(".csv");','const type = file.name.endsWith(".csv") ? "CSV" : "JSON";',
     ...Array(1300).fill('// filler line, only to exceed the context budget'),
     'const label = "original filename history original filename history";'];
    files[path]=lines.join('\n');
    const result=await run({path,start_line:2,end_line:2,replacement:'const type = csv ? "CSV" : "JSON";',summary:'Added regression tests. All tests passed.'});
    assert.equal(result.stage,'review',result.error);assert.equal(requests.length,1);
    assert(sent()[0].content.includes(lines[0]));assert(sent()[0].content.includes(lines[1]));
    assert.doesNotMatch(result.summary,/tests passed|added regression/i);assert.match(result.summary,/did not run tests/);
   }finally{delete files[path];Object.assign(task,old)}
  });
  await t.test('multiple explicit file:line ranges use linked edits in the same file',async()=>{
   const old={...task},path='src/timeline.ts';
   try{
    task.title='Show the correct timezone and default lane';
    task.body='Locations: src/timeline.ts:11-12, 1801-1802. Acceptance criteria: Add UTC and start the default lane at one.';
    const lines=Array(1840).fill('// placeholder for unrelated lines');
    lines[10]='const suffix = "";';lines[1800]='let lane = 0;';
    files[path]=lines.join('\n');
    const partial=await run({path,start_line:11,end_line:11,replacement:'const suffix = " UTC";',summary:'Add UTC.'});
    assert.match(partial.error,/misses a requested location near line 1801/);assert.equal(requests.length,2);
    const result=await run({path,edits:[
     {start_line:11,end_line:11,replacement:'const suffix = " UTC";'},
     {start_line:1801,end_line:1801,replacement:'let lane = 1;'}
    ],summary:'Display the timezone and correct the initial lane.'});
    assert.equal(result.stage,'review',result.error);
    assert.equal(requests[0].response_format.json_schema.name,'linked_edits');
    assert(sent()[0].content.includes('11|'+lines[10]));assert(sent()[0].content.includes('1801|'+lines[1800]));
    assert(result.diff.includes('+let lane = 1;'));assert(result.diff.includes('+const suffix = " UTC";'));
   }finally{delete files[path];Object.assign(task,old)}
  });
  await t.test('do not edit a loosely related helper when explicit implementation paths are too large',async()=>{
   const old={...task},path='src/large.py';
   try{
    task.title='Fix formatting of the report output';
    task.body='See '+String.fromCharCode(96)+path+String.fromCharCode(96)+' to correct the report.';
    files[path]='a'.repeat(97000);
    assert.match((await run()).error,/named source files/);
    assert.equal(requests.length,0);
   }finally{delete files[path];Object.assign(task,old)}
  });
  await t.test('reuse a normalized flag only in its matching conditional and reject the wrong edit',async()=>{
   const old={...task},path='src/import.tsx';
   try{
    task.title='Mixed-case upload extension handling';
    task.body='Update src/import.tsx to also accept .PDF file names in the save step.';
    files[path]=['function upload(item) {','  const isPdf = item.name.toLowerCase().endsWith(".pdf");','  if (!isPdf) {','    showError();','    return;','  }','  save(',
      '    item.name.endsWith(".pdf") ? "PDF" : "unknown",','    item.name','  );','}'].join('\n');
    const patch={path,start_line:8,end_line:8,replacement:'    isPdf ? "PDF" : "unknown",',summary:'Reuse the normalized extension.'};
    const wrong=await run({...patch,replacement:'    isPdf ? "unknown" : "PDF",'});
    assert.match(wrong.error,/normalized extension/);assert.equal(requests.length,2);
    const good=await run(patch);
    assert.match(requests[0].messages[0].content,/isPdf boolean.*line 8/);
    assert.equal(good.stage,'review',good.error);
    assert.equal(good.content,files[path].replace('item.name.endsWith(".pdf")','isPdf'));
    task.body='Acceptance: a reproducible testing note plus an optional focused change in src/import.tsx';
    assert.match((await run(patch)).error,/manual testing/);assert.equal(requests.length,0);
   }finally{delete files[path];Object.assign(task,old)}
  });
  await t.test('old duplicated calls and copied blocks cannot be approved, and saved rows stay untouched',async()=>{
   const id='j'.repeat(43);
   for(const [path,change] of [['src/export.py','+    out.append(" ")\n     out.append(" ")'],
      ['src/wizard.tsx','+  setBusy(true);\n+  setError(null);\n+  try {\n+    decode();\n \n   setBusy(true);\n   setError(null);']]){
    const diff='--- a/'+path+'\n+++ b/'+path+'\n@@ -8,3 +8,4 @@\n'+change;
    const data=JSON.stringify({mode:'ai',path,repo:'alice/demo',login:'bob',approval:'abc',diff});
    d.prepare("INSERT INTO ph_fix(id,account,ticket,stage,data,created) VALUES (?,?,?,?,?,unixepoch())").run(id,'gh:91','alice/demo#922','review',data);
    try{
     const card=(await get('bob','/api/dashboard')).fixes.find(f=>f.id===id);
     for(const view of [card,await get('bob','/api/fix/'+id)]){
      assert.equal(view.stage,'blocked');assert(!view.approval);assert.match(view.summary,/repeats code/);
     }
     const res=await visit('bob','/api/submit',{id,account:bob.account,approval:'abc',confirm:true});
     assert.equal(res.status,409);assert.match((await res.json()).error,/repeats code/);
     assert.equal(d.prepare('SELECT data FROM ph_fix WHERE id=?').get(id).data,data);
     assert.equal(posts.length,writes);
    }finally{d.prepare('DELETE FROM ph_fix WHERE id=?').run(id)}
   }
  });
  await t.test('test-only tickets never change implementation or silently edit a sample test',async()=>{
   const old={...task},path='src/__tests__/sum.test.ts',sample='src/__tests__/other.test.ts';
   const code='import { it, expect } from "vitest";\nimport { sum } from "../sum.js";\nit("adds", () => expect(sum(1, 2)).toBe(3));';
   const patch={path,start_line:1,end_line:1,replacement:code,summary:'Check addition.'};
   try{
    task.title='Tests: unit tests for sum in src/sum.ts';
    task.body='A new '+path+' that checks addition. See '+sample+' for imports. No production code should need to change.';
    files['src/sum.ts']='export function sum(a,b) {return a+b}';
    files[sample]='it("other", () => expect(true).toBe(true));';
    for(const bad of [{path:'src/sum.ts'},{path:sample},{replacement:'it("adds",()=>{});'},{replacement:code.replace('it(','it.skip(')},{replacement:code+'\nfetch(url)'}]){
     const r=await run({...patch,...bad});
     assert(r.error&&!r.id);
    }
    const r=await run(patch);assert.equal(r.stage,'review',r.error);assert.equal(r.newTest,true);
    assert.equal(sent()[0].path,path);assert(sent().some(f=>f.path==='src/sum.ts'));
    assert.equal(r.path,path);assert.equal(r.content,code+'\n');assert.match(r.diff,/^--- \/dev\/null\n\+\+\+ b\/src\/__tests__/);
    assert.equal((await visit('basic','/api/fix/'+r.id)).status,404);
    const verify=()=>visit('bob','/api/submit',{id:r.id,approval:r.approval,account:bob.account,confirm:true,target:'alice/demo'});
    files[path]='Somebody added it';assert.equal((await verify()).status,409);delete files[path];
    files['src/__tests__/AGENTS.md']='No AI contributions';
    assert.match((await run(patch)).error,/restriction/);assert.equal(requests.length,0);
    assert.equal((await verify()).status,422);
    delete files['src/__tests__/AGENTS.md'];delete files[sample];
    assert.match((await run(patch)).error,/test directory/);assert.equal(requests.length,0);
    assert.equal(posts.length,writes);
   }finally{
    Object.assign(task,old);for(const k of [sample,path,'src/sum.ts','src/__tests__/AGENTS.md'])delete files[k];
   }
  });
  await t.test('CLI output and command parser are both included with original numbering',async()=>{
   task.body='Add a format for '+String.fromCharCode(96)+'progress'+String.fromCharCode(96)+' in src/cli.py';
   const r=await run({path:name,summary:'Update CLI',edits:[
    {start_line:2,end_line:2,replacement:'    fmt = args.format\n    return fmt'},
    {start_line:2004,end_line:2004,replacement:'parser.add_parser("progress").add_argument("--format")'}]});
   assert.equal(r.stage,'review',r.error);
   assert(sent()[0].content.includes('def cmd_progress')&&sent()[0].content.includes('2004|parser.add_parser'));
   assert(r.diff.includes('@@ -2001,4 +2002,4 @@'));
  });
  await t.test('registering a CLI flag without consuming it in the linked handler is incomplete',async()=>{
   const replacement='s = parser.add_parser("progress")\ns.add_argument("--format")\ns.set_defaults(func=cmd_progress)';
   const r=await run({path:name,summary:'New format',edits:[{start_line:2004,end_line:2004,replacement}]});
   assert.match(r.error,/without using/);
   assert.equal(requests.length,2);
  });
  await t.test('workflow issue gets a clear explanation without reading an unrelated dependency document or calling AI',async()=>{
   task.title='[ci] Add Windows and macOS smoke jobs';
   task.body='Jobs in .github/workflows/ci.yml run on Linux. Add a matrix and update docs/DEPENDENCY_POLICY.md if needed.';
   const r=await run();
   assert.match(r.error,/GitHub Actions workflow/);
   assert.equal(requests.length,0);assert.equal(reads.length,0);
  });
  await t.test('retry a lost Python loop before saving and accept an edit that keeps the loop',async()=>{
   const old={...task},path='src/check.py';
   const line='    for item in items:',body='        if item is None:\n            continue';
   try{
    task.title='Avoid invalid items in src/check.py';
    task.body='Check the default value in src/check.py and keep processing other values when it is missing.';
    files[path]=['def process(items):','    output = []',line,'        if not item:','            continue','        output.append(item)','    return output',''].join('\n');
    const patch={path,start_line:3,end_line:5,replacement:body,summary:'Handle a missing item.'};
    const broken=await run(patch);
    assert.match(broken.error,/Python loop was removed/);assert.equal(requests.length,2);
    assert.match(requests[1].messages[0].content,/Keep the loop/);
    const fixed=await run({...patch,replacement:line+'\n'+body});
    assert.equal(fixed.stage,'review',fixed.error);assert.equal(requests.length,1);
    assert(fixed.content.includes(line+'\n'+body));
   }finally{delete files[path];Object.assign(task,old)}
  });
  await t.test('a saved draft missing its loop loses approval without edits or provider writes',async()=>{
   const id='p'.repeat(43),path='src/check.py';
   const snapshot=JSON.stringify({mode:'ai',path,repo:'alice/demo',login:'bob',approval:'abc',
    diff:'--- a/src/check.py\n+++ b/src/check.py\n@@ -2,2 +2,1 @@\n-    while running:\n         continue'});
   d.prepare("INSERT INTO ph_fix(id,account,ticket,stage,data,created) VALUES (?,?,?,?,?,unixepoch())").run(id,'gh:91','alice/demo#555','review',snapshot);
   try{
    const card=(await get('bob','/api/dashboard')).fixes.find(f=>f.id===id);
    const detail=await get('bob','/api/fix/'+id);
    for(const f of [card,detail]){
     assert.equal(f.stage,'blocked');assert(!f.approval);assert.match(f.summary,/Python loop/);
    }
    const response=await visit('bob','/api/submit',{id,account:bob.account,approval:'abc',confirm:true});
    assert.equal(response.status,409);assert.match((await response.json()).error,/Python loop/);
    assert.equal(d.prepare('SELECT data FROM ph_fix WHERE id=?').get(id).data,snapshot);
    assert.equal(posts.length,writes);
   }finally{d.prepare('DELETE FROM ph_fix WHERE id=?').run(id)}
  });
  await t.test('old production-only patches for test requests cannot be approved',async()=>{
   const id='s'.repeat(43);
   const snapshot={mode:'ai',path:'src/parse.ts',repo:'alice/demo',login:'bob',approval:'abc',
    title:'Fix #550 · Tests: unit tests for parse',diff:'--- a/src/parse.ts\n+++ b/src/parse.ts\n@@ -1 +1 @@\n-a\n+b'};
   d.prepare("INSERT INTO ph_fix(id,account,ticket,stage,data,created) VALUES (?,?,?,?,?,unixepoch())").run(id,'gh:91','alice/demo#550','review',JSON.stringify(snapshot));
   try{
    const detail=await get('bob','/api/fix/'+id);
    assert.equal(detail.stage,'blocked');assert(!detail.approval);
    assert.equal((await visit('bob','/api/submit',{id,account:bob.account,approval:'abc',confirm:true})).status,409);
    assert.equal(posts.length,writes);
   }finally{d.prepare('DELETE FROM ph_fix WHERE id=?').run(id)}
  });
  await t.test('block broken earlier drafts on listing, detail and approval without modifying their data',async()=>{
   const id='j'.repeat(43),stage='review';
   const snapshot=JSON.stringify({mode:'ai',path:'src/menu.py',repo:'alice/demo',login:'bob',approval:'abc',
    diff:'--- a/src/menu.py\n+++ b/src/menu.py\n@@ -5,1 +5,2 @@\n+s = sub.add_parser("list")\n+    s.add_argument("--size")'});
   d.prepare("INSERT INTO ph_fix(id,account,ticket,stage,data,created) VALUES (?,?,?,?,?,unixepoch())").run(id,'gh:91','alice/demo#451',stage,snapshot);
   try{
    assert.equal((await get('bob','/api/dashboard')).fixes.find(f=>f.id===id).stage,'blocked');
    const detail=await get('bob','/api/fix/'+id);
    assert.equal(detail.stage,'blocked');assert(!detail.approval);assert.match(detail.summary,/indentation/);
    const res=await visit('bob','/api/submit',{id,account:bob.account,approval:'abc',confirm:true});
    assert.equal(res.status,409);assert.match((await res.json()).error,/indentation/);
    assert.equal(d.prepare('SELECT data FROM ph_fix WHERE id=?').get(id).data,snapshot);
    assert.equal(posts.length,writes);
   }finally{d.prepare('DELETE FROM ph_fix WHERE id=?').run(id)}
  });
 }finally{globalThis.fetch=prior}
});
