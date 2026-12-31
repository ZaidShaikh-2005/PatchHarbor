import {readFileSync} from 'node:fs';
import test from 'node:test';
import {strict as assert} from 'node:assert';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../web/cloud.js',import.meta.url),'utf8');
const fix={id:'x'.repeat(43),repo:'alice/demo',ticket:'alice/demo#7',number:7,title:'Fix typo',summary:'Typo',mode:'basic',
 diff:'-bad\n+good',approval:'proof',login:'bob',stage:'review',created:Date.now()/1000,base:'main',branch:'patchharbor/demo',body:'Fix',sha:'abcd1234'};
function dashboard(f,publicPR){
 const clicks=[],requests=[];
 const ui={location:{hostname:'test.vercel.app'},document:{contains:()=>true,addEventListener:(key,fn)=>{if(key==='click')clicks.push(fn)}},
  tr:x=>x,esc:x=>x,external:(url,name)=>name,stamp:()=>'',fix:f,publicPR,
  $:()=>({open:false}),modal:()=>{},toast:()=>{},page:'dashboard',render:()=>{},dialogId:0,
  send:async(path,body)=>{requests.push({path,body});return {url:'https://github.com/alice/demo/pull/47'}}};
 const html=runInNewContext(source+`
  account={login:'bob',github:true,account:'sample',publicPR};fixes=[fix];repoAccess={repos:[]};
  cloud=send;reloadBoard=async()=>{};queuePanel()`,ui);
 const button={dataset:{cloud:'approve',id:f.id},closest:()=>true};
 return {html,requests,approve:()=>clicks[0]({target:{closest:()=>button}})};
}
for(const auto of [true,false])test('inline approval for '+(auto?'autopilot':'manual')+' sends exactly one reviewed request',async()=>{
 const result=dashboard({...fix,auto},'connected');
 assert.match(result.html,/\+good/);assert.match(result.html,/bob\/demo/);
 assert.match(result.html,/Approve &amp; submit PR|Approve & submit PR/);
 assert.doesNotMatch(result.html,/checkbox|Create your fork first|Check again/);
 assert.equal(result.requests.length,0);
 await Promise.all([result.approve(),result.approve()]);
 assert.deepEqual(JSON.parse(JSON.stringify(result.requests)),[{path:'submit',body:{id:fix.id,approval:'proof',confirm:true,publicGrant:true,target:'bob/demo'}}]);
});
test('missing grant and expired approvals never show an inline submit action',async()=>{
 const connect=dashboard(fix,'available');
 assert.match(connect.html,/Enable one-click PRs/);assert.match(connect.html,/state=public-pr/);
 assert.doesNotMatch(connect.html,/data-cloud="approve"/);
 const expired=dashboard({...fix,created:0},'connected');
 assert.doesNotMatch(expired.html,/data-cloud="approve"/);
 await expired.approve();
 assert.equal(expired.requests.length,0);
});
