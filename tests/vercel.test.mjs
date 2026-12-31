import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../cloud/worker.mjs';
import gateway from '../deploy/vercel/api/patchharbor.mjs';

const site='https://patchharbor-zaid.fancythistle128.chatgpt.site';
const front='https://project-test.vercel.app';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_patchharbor.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../drizzle/0001_public_grants.sql',import.meta.url),'utf8'));
const env={PH_ORIGIN:site,PH_VERCEL_ORIGIN:front,PH_VAULT:'aa'.repeat(32),GITHUB_CLIENT_ID:'sample',GITHUB_CLIENT_SECRET:'example',
 DB:{prepare(sql){return {bind(...args){const p=db.prepare(sql);return {first:()=>p.get(...args),run:()=>({meta:p.run(...args)}),all:()=>({results:p.all(...args)})}}}},batch:qs=>qs.map(q=>q.run())}};
let writes=0,apiRequests=0;
globalThis.fetch=async (input,options)=>{
 const url=new URL(input);
 if(url.origin===site){
  const req=new Request(input,options);apiRequests++;
  assert(!req.headers.has('oai-authenticated-user-id'));
  assert(!req.headers.has('authorization'));
  assert(!(req.headers.get('cookie')||'').includes('unrelated'));
  return worker.fetch(req,env);
 }
 if(url.href==='https://github.com/login/oauth/access_token'){
  const body=JSON.parse(options.body);
  if(body.client_id==='oauth-demo'){
   assert.equal(body.redirect_uri,site+'/auth/published');assert(body.code_verifier);
   return Response.json({access_token:'mock-public',scope:'public_repo'});
  }
  assert.equal(body.redirect_uri,site+'/auth/authorized');assert(body.code_verifier);
  return Response.json({access_token:'mock-token',expires_in:3600});
 }
 if(url.href==='https://api.github.com/user')return Response.json({id:17,login:'example'});
 if(url.href==='https://openrouter.ai/api/v1/auth/keys')return Response.json({key:'sample-model-token'});
 writes++;throw new Error('Unexpected external request');
};
const cookie=(r,name)=>r.headers.getSetCookie().find(x=>x.startsWith('__Host-ph-'+name+'='))?.split(';')[0];
async function send(path,session='',body=null,extra={}){
 const headers={cookie:session+'; unrelated=1','oai-authenticated-user-id':'forged','oai-authenticated-user-email':'forged','authorization':'unused'};
 if(body)Object.assign(headers,{'content-type':'application/json','x-patchharbor':'1',origin:front});
 return gateway.fetch(new Request(front+path,{method:body?'POST':'GET',headers:{...headers,...extra},body:body?JSON.stringify(body):undefined}));
}
test('Production login preserves state, PKCE, host-only cookies and saved dashboard data',async()=>{
 const start=await send('/api/patchharbor?ph=auth/github');
 const gh=new URL(start.headers.get('location'));
 assert.equal(gh.origin,'https://github.com');
 assert.equal(gh.searchParams.get('redirect_uri'),site+'/auth/authorized');
 const state=gh.searchParams.get('state');assert.match(state,/^vc\./);
 const cb='/auth/authorized?code=dummy&state='+state;
 const relay=await worker.fetch(new Request(site+cb+'&redirect_uri=https://invalid.example'),env);
 assert.equal(relay.status,303);const to=new URL(relay.headers.get('location'));
 assert.equal(to.origin,front);assert.equal(to.searchParams.get('redirect_uri'),null);
 assert.equal((await send(to.pathname+to.search)).status,403);
 const done=await send(to.pathname+to.search,cookie(start,'flow'));
 assert.equal(done.status,303);assert.equal(done.headers.get('location'),'/#dashboard');
 const session=cookie(done,'session');assert(session);
 assert(done.headers.getSetCookie().every(x=>x.includes('Secure; HttpOnly; SameSite=Lax')));
 assert(!done.headers.get('location').includes(session));
 const {user}=await (await send('/api/me',session)).json();assert.equal(user.login,'example');
 const nativeDraft={account:user.account,repo:'sample/project',number:7,title:'Queued',note:'test'};
 assert.equal((await send('/api/save',session,nativeDraft)).status,200);
 assert.equal((await (await send('/api/dashboard',session)).json()).saved[0].note,'test');
 const ai=await send('/auth/ai',session);
 const aiURL=new URL(ai.headers.get('location'));assert.equal(aiURL.searchParams.get('callback_url'),front+'/auth/model');
 const aiCallback='/auth/model?code=test&state='+aiURL.searchParams.get('state');
 assert.equal((await send(aiCallback,session+'; '+cookie(ai,'flow'))).status,303);
 assert.equal((await (await send('/api/me',session)).json()).user.ai,true);
 assert.equal((await send('/api/submit',session,{account:user.account,confirm:false})).status,403);
 assert.equal(writes,0);
 assert.equal((await send('/api/logout',session,{account:user.account})).status,200);
 assert.equal((await send('/api/dashboard',session)).status,401);
});
test('Gateway rejects unknown targets, cross-origin writes, invalid state and forged identity',async()=>{
 const count=apiRequests;
 assert.equal((await send('/api/patchharbor?ph=setup/github')).status,404);
 assert.equal((await send('/api/patchharbor?ph=https://evil.example')).status,404);
 assert.equal((await send('/api/save','',{},{origin:'https://evil.example'})).status,403);
 assert.equal((await send('/api/save','',{}, {'x-patchharbor':'0'})).status,403);
 assert.equal(apiRequests,count);
 assert.equal((await (await send('/api/me')).json()).user,null);
 assert.equal((await send('/auth/authorized?state=bogus&code=example')).status,403);
 const r=await worker.fetch(new Request(site+'/auth/authorized?state=vc.'+'z'.repeat(43)+'&code=example'),{...env,PH_VERCEL_ORIGIN:'https://evil.example'});
 assert.equal(r.status,503);assert.equal(r.headers.get('location'),null);
 assert.equal(writes,0);
});
test('Vercel public approval opt-in follows PKCE, preserves login and never publishes on callback',async()=>{
 env.PH_PUBLIC_ID='oauth-demo';env.PH_PUBLIC_SECRET='mock-not-real';
 const first=await send('/auth/github');
 const state=new URL(first.headers.get('location')).searchParams.get('state');
 const signed=await send('/auth/authorized?state='+state+'&code=demo',cookie(first,'flow'));
 const session=cookie(signed,'session');
 const me=async()=>(await (await send('/api/me',session)).json()).user;
 const user=await me();
 assert.equal(user.publicPR,'available');
 const auth=await send('/api/patchharbor?ph=auth/github&state=public-pr',session);
 const url=new URL(auth.headers.get('location'));
 assert.equal(url.searchParams.get('scope'),'public_repo');
 assert.equal(url.searchParams.get('redirect_uri'),site+'/auth/published');
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert(!url.search.includes('mock-not-real'));
 const cb='/auth/published?state='+url.searchParams.get('state')+'&code=demo';
 const relay=await worker.fetch(new Request(site+cb),env);
 const via=cb.replace('/auth/published','/auth/authorized');
 assert.equal(relay.headers.get('location'),front+via);
 assert.equal((await send(via,session)).status,403);
 assert.equal((await send(via,session+'; '+cookie(auth,'flow'))).status,303);
 assert.equal((await me()).publicPR,'connected');
 assert.equal((await send('/api/disconnect',session,{account:user.account,provider:'publisher'})).status,200);
 assert.equal((await me()).publicPR,'available');
 assert.equal((await send('/setup/publisher',session)).status,404);
 assert.equal(writes,0);
});
