import {readFileSync} from 'node:fs';
import test from 'node:test';
import {strict as assert} from 'node:assert';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../web/cloud.js',import.meta.url),'utf8');
const fix={id:'x'.repeat(43),repo:'alice/demo',ticket:'alice/demo#7',number:7,title:'Fix typo',summary:'Typo',mode:'basic',
 diff:'-bad\n+good',approval:'proof',login:'bob',stage:'review',created:Date.now()/1000,base:'main',branch:'patchharbor/demo',body:'Fix',sha:'abcd1234',route:{kind:'reuse',delegated:true,target:'bob/demo',destinationId:70,sizeKB:2048}};
function dashboard(f,publicPR){
 const clicks=[],requests=[];
 const ui={location:{hostname:'test.vercel.app'},document:{contains:()=>true,addEventListener:(key,fn)=>{if(key==='click')clicks.push(fn)}},
  tr:x=>x,esc:x=>x,external:(url,name)=>name,stamp:()=>'',fix:f,publicPR,
  $:()=>({open:false}),modal:()=>{},toast:()=>{},page:'dashboard',render:()=>{},dialogId:0,
  send:async(path,body)=>{requests.push({path,body});return {url:'https://github.com/alice/demo/pull/47'}}};
 const html=runInNewContext(source+`
  account={login:'bob',github:true,account:'sample',publicPR};fixes=[fix];repoAccess={repos:[]};
  cloud=send;reloadBoard=async()=>{};queuePanel()`,ui);
 const button={dataset:{cloud:'approve',id:f.id,route:f.route?.kind,dest:f.route?.target,repoId:String(f.route?.destinationId??'')},closest:()=>true};
 return {html,requests,approve:()=>clicks[0]({target:{closest:()=>button}})};
}
for(const auto of [true,false])test('inline approval for '+(auto?'autopilot':'manual')+' sends exactly one reviewed request',async()=>{
 const result=dashboard({...fix,auto},'connected');
 assert.match(result.html,/\+good/);assert.match(result.html,/bob\/demo/);
 assert.match(result.html,/Approve &amp; submit PR|Approve & submit PR/);
 assert.doesNotMatch(result.html,/checkbox|Create your fork first|Check again/);
 assert.equal(result.requests.length,0);
 await Promise.all([result.approve(),result.approve()]);
 assert.deepEqual(JSON.parse(JSON.stringify(result.requests)),[{path:'submit',body:{id:fix.id,approval:'proof',confirm:true,publicGrant:true,target:'bob/demo',route:'reuse',destinationId:70,createFork:false}}]);
});
test('missing grant and expired approvals never show an inline submit action',async()=>{
 const connect=dashboard({...fix,route:{kind:'unknown',reason:'connect'}},'available');
 assert.match(connect.html,/Enable one-click PRs/);assert.match(connect.html,/state=public-pr/);
 assert.doesNotMatch(connect.html,/data-cloud="approve"/);
 const expired=dashboard({...fix,created:0},'connected');
 assert.doesNotMatch(expired.html,/data-cloud="approve"/);
 await expired.approve();
 assert.equal(expired.requests.length,0);
});
test('direct write needs no fork, and only the new fork action requests creation',async()=>{
 for(const kind of ['direct','new','unknown']){
  const target=kind==='direct'?'alice/demo':'bob/demo';
  const result=dashboard({...fix,route:{kind,target,delegated:true,destinationId:kind==='direct'?44:null,sizeKB:2048}},'connected');
  assert.match(result.html,/2 MiB/);
  if(kind==='unknown')assert.doesNotMatch(result.html,/data-cloud="approve"/);
  if(kind==='direct')assert.match(result.html,/Create a branch directly in <b>alice\/demo/);
  if(kind==='new')assert.match(result.html,/Approve new fork & submit PR/);
  await result.approve();
  if(kind==='unknown'){assert.equal(result.requests.length,0);continue}
  assert.equal(result.requests[0].body.target,target);
  assert.equal(result.requests[0].body.createFork,kind==='new');
 }
});
test('queue groups by write access, then reusable fork, then new fork and unknown. Filtering hides unrelated approvals',()=>{
 const rows=['new','unknown','reuse','direct'].map((kind,n)=>({...fix,id:String(n),title:kind+'-card',route:{...fix.route,kind}}));
 const ui={rows,document:{addEventListener:()=>{}},tr:x=>x,esc:x=>x,external:(u,n)=>n};
 const [all,direct]=runInNewContext(source+`
  account={login:'bob',github:true,publicPR:'connected'};fixes=rows;
  const all=queuePanel();routeFilter='direct';[all,queuePanel()]`,ui);
 const positions=['direct','reuse','new','unknown'].map(name=>all.indexOf(name+'-card'));
 assert(positions.every(n=>n>0));assert.deepEqual([...positions].sort((a,b)=>a-b),positions);
 assert.match(direct,/direct-card/);assert.doesNotMatch(direct,/new-card|reuse-card|unknown-card/);
});
test('write-only switch is per account and passed to every scan',async()=>{
 const values=new Map(),log=[];
 const ui={document:{addEventListener:()=>{}},tr:x=>x,esc:x=>x,page:'dashboard',$:()=>null,log,
  localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}};
 await runInNewContext(source+`
  account={login:'bob',github:true,account:'bob'};
  setPreference('write-only','yes');
  cloud=async(path,data)=>{log.push(data.writeOnly);return {status:'no-match'}};
  reloadBoard=async()=>{};
  (async()=>{await runAutopilot(true);account.account='alice';await runAutopilot(true)})()`,ui);
 assert.deepEqual(log,[true,false]);
});
test('scan details survive cooldown and do not cross accounts or record fake scans',async()=>{
 const values=new Map();
 const ui={document:{addEventListener:()=>{}},tr:x=>x,esc:x=>x,page:'dashboard',$:()=>null,
  localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}};
 const [before,after,html,other]=await runInNewContext(source+`
  account={login:'bob',github:true,account:'bob'};
  const start=Math.floor(Date.now()/1000);
  reloadBoard=async()=>{};
  (async()=>{
   cloud=async()=>({status:'no-match',seen:16,checked:3,created:0,scannedAt:start,nextAt:start+600,skips:{rules:2,model:1}});
   await runAutopilot(true);
   const before=scanReport();
   cloud=async()=>({status:'cooldown',checked:0,nextAt:start+130});
   await runAutopilot(true);
   const after=scanReport(),html=autoPanel();
   account.account='alice';
   return [before,after,html,scanReport()];
  })()`,ui);
 assert.match(before,/16 issues found.*3 checked.*0 queued/);
 assert.match(before,/2 project rules.*1 AI draft rejected/);
 assert.equal(before,after);assert.equal(other,'');
 assert.match(html,/No new search ran/);assert.match(html,/Next check at/);
});
test('workflow tasks never reach the generate dialog in Discover',()=>{
 const ui={document:{addEventListener:()=>{}},tr:x=>x,url:()=>'',external:()=>'',modal:(title,text)=>{ui.result=text}};
 runInNewContext(source+`
  account={github:true};solveDialog({title:'Run tests in the checks workflow',body:'.github/workflows/checks.yml'});`,ui);
 assert.match(ui.result,/No AI request was sent/);assert.doesNotMatch(ui.result,/Generate fix/);
});

const brokenLoop=['--- a/src/check.py','+++ b/src/check.py','@@ -10,4 +10,3 @@',
 '     output = []','-    for value in values:','-        if not value:','-            continue',
 '+        if value is None:','+            continue'].join('\n');
test('a missing Python loop cannot be approved from a legacy queue or full review',async()=>{
 const item={...fix,mode:'ai',diff:brokenLoop,content:'',path:'src/check.py',summary:'Tests cover both cases.'};
 const ui={item,validItem:()=>true,document:{addEventListener(){}},tr:x=>x,esc:String,external:(u,x)=>x,
  url:()=>'',key:()=>'',modal:(_,html)=>{ui.preview=html},stamp:()=>''};
 const [html,allowed,proof]=await runInNewContext(source+`
  account={login:'bob',github:true,account:'sample',publicPR:'connected'};
  let saved=[];cloud=async()=>({account:'sample',saved:[],fixes:[item]});
  (async()=>{await reloadBoard();previewProposal(item);return [queuePanel(),canApprove(item),proposal.approval]})()`,ui);
 assert.match(html,/Approval queue.*0<\/h2>/);assert.match(html,/Approval blocked/);
 for(const body of [html,ui.preview]){
  assert.match(body,/Python loop was removed/);
  assert.doesNotMatch(body,/data-cloud="(?:approve|submit)"|Tests cover/);
 }
 assert.equal(allowed,false);assert.equal(proof,undefined);assert.equal(item.approval,'proof');assert.equal(item.stage,'review');
 const stale=dashboard(item,'connected');await stale.approve();assert.equal(stale.requests.length,0);
});
test('changed loops and non-Python diffs remain reviewable, test claims are qualified',()=>{
 const ui={document:{addEventListener(){}},tr:x=>x};
 const evaluate=runInNewContext(source+'\n(f)=>[reviewDraft(f).stage,reviewSummary(f)]',ui);
 const item={...fix,mode:'ai',summary:'Tests cover both cases.'};
 for(const diff of [brokenLoop.replace('+        if','+    for value in clean:\n+        if'),
                    brokenLoop.replace('+++ b/src/check.py','+++ b/guide.md')]){
  const [stage,summary]=evaluate({...item,diff});assert.equal(stage,'review');assert.match(summary,/not verified/);
 }
 const old=brokenLoop.replace('-    for value in values:', '-    while pending:').replaceAll('\n','\r\n');
 assert.equal(evaluate({...item,diff:old})[0],'blocked');
 assert.equal(evaluate({...item,diff:brokenLoop.replaceAll('check.py','test_check.py').replace('+        if','+    if')})[1],item.summary);
});
test('manual cooldown never advances the automatic scan or spends a second request',async()=>{
 const values=new Map(),clock={now:1800000100000};
 const ui={document:{addEventListener(){}},tr:x=>x,esc:String,clock,Date:class extends Date{static now(){return clock.now}},page:'dashboard',$:()=>null,
  localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}};
 const result=await runInNewContext(source+`
  account={github:true,account:'bob'};
  let calls=0;reloadBoard=async()=>{};
  const last={status:'no-match',scannedAt:1800000100,nextAt:1800000700,seen:13,checked:3,created:0,skips:{}};
  cloud=async()=>{calls++;return {status:'cooldown',nextAt:1800000600,last}};
  (async()=>{
   await runAutopilot();const first=autoNext;await runAutopilot(true);
   const report=autoPanel(),time=autoNext;
   clock.now=1800000600001;await runAutopilot();
   const available=autoStatusText();
   account={github:true,account:'alice'};await runAutopilot(true);
   return {calls,first,time,report,available};
  })()`,ui);
 assert.equal(result.calls,2);assert.equal(result.first,1800000700000);
 assert.equal(result.first,result.time);assert.match(result.report,/Search now available at/);
 assert.match(result.report,/Waiting/);assert.match(result.report,/13 issues found/);
 assert.match(result.available,/You can search now/);
});
