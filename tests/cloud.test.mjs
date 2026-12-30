import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import worker from '../cloud/worker.mjs';
import test from 'node:test';
const d=new DatabaseSync(':memory:');
d.exec(readFileSync(new URL('../drizzle/0000_patchharbor.sql',import.meta.url),'utf8'));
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
let posts=[],nextUser=owner,problem=false,malformed=false,changed=false;
const gh='https://api.github.com',base='/repos/alice/demo';
globalThis.fetch=async(input,opts={})=>{
 const u=new URL(input),path=u.pathname,body=opts.body?JSON.parse(opts.body):null;
 const ok=o=>Response.json(o);
 if(u.host==='github.com'&&path==='/login/oauth/access_token'){
  assert.ok(body.code_verifier);return ok({access_token:'test-'+nextUser.login,expires_in:3600})
 }
 if(u.host==='openrouter.ai'){
  if(path==='/api/v1/auth/keys')return ok({key:'example-ai-only'});
  assert.equal(body.model,'openrouter/free');assert(!opts.body.includes('test-alice'));assert(!opts.body.includes('private note'));
  return ok({choices:[{message:{content:JSON.stringify({path:malformed?'other.md':'README.md',before:'Wlcome',after:'Welcome',summary:'Fix a typo.'})}}]});
 }
 assert.equal(u.origin,gh);
 if(path==='/app-manifests/registration/conversions')return ok({owner,url:site,client_id:'example',client_secret:'only-in-test',slug:'patchharbor-sample'});
 if(path==='/user')return ok(opts.headers.Authorization==='Bearer test-bob'?{id:91,login:'bob'}:owner);
 if(opts.method==='POST'){
  posts.push({path,body});
  if(path===base+'/git/trees')return ok({sha:b});
  if(path===base+'/git/commits')return ok({sha:b});
  if(path===base+'/git/refs')return ok({object:{sha:b}});
  if(path===base+'/pulls')return problem?ok({}):ok({number:32});
 }
 if(path===base)return ok(repo);
 if(path===base+'/issues/15')return ok(issue);
 if(path===base+'/git/ref/heads/main')return ok({object:{sha:changed?b:a}});
 if(path===base+'/git/trees/'+a)return ok({tree:[{type:'blob',mode:'100644',path:'README.md',size:7}]});
 if(path===base+'/contents/README.md')return ok({type:'file',size:7,content:btoa('Wlcome\n'),encoding:'base64',sha:b});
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
 const f=await (await visit('alice','/api/generate',{...input,account:alice.account})).json();
 const req={account:alice.account,id:f.id,approval:f.approval,confirm:true,target:repo.full_name};
 problem=true;
 assert.equal((await visit('alice','/api/submit',req)).status,409);
 assert.equal((await get('alice','/api/fix/'+f.id)).stage,'blocked');
 assert.equal((await visit('alice','/api/submit',req)).status,409);assert.equal(posts.length,8);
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
