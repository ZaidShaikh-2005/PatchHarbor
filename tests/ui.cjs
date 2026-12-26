/* Execute the actual UI render and command handlers against a real loopback API.
   Deliberately small DOM test double. This does not test CSS or layout. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const origin='http://127.0.0.1:'+process.argv[2];
const nodes=new Map();
function elem(s){
 if(!nodes.has(s))nodes.set(s,{innerHTML:'',value:'',classList:{remove(){},toggle(){}},close(){this.open=false},showModal(){this.open=true}});
 return nodes.get(s);
}
const ctx=vm.createContext({document:{querySelector:elem,querySelectorAll:()=>[],addEventListener(){}},
 sessionStorage:{getItem:()=>'',setItem(){},removeItem(){}},setTimeout:()=>{},clearTimeout(){},setInterval(){},console,
 window:{scrollTo(){}},fetch:(u,options)=>fetch(origin+u,options)});
const run=code=>vm.runInContext(code,ctx);
(async()=>{
 const until=Date.now()+13000;
 while(true){
  try{await fetch(origin);break;}catch(e){if(Date.now()>until)throw e;await new Promise(r=>setTimeout(r,100));}
 }
 run(fs.readFileSync('harbor/ui/app.js','utf8'));
 ctx.localKey=fs.readFileSync(process.argv[3],'utf8');
 await run('key=localKey;refresh()');
 assert.equal(run('state.sealed'),true);
 await run("run('start')");
 while(!run("state.actions.some(a=>a.kind==='contribution')")){
  if(Date.now()>until)throw Error(JSON.stringify(run('state.jobs')));
  await new Promise(r=>setTimeout(r,250));await run('refresh()');
 }
 for(const name of run('Object.keys(path)')){
   ctx.tab=name;await run("run('page',tab)");
   assert.ok(elem('#view').innerHTML.includes('<h1>'),name);
 }
 await run("openAction(state.actions.find(a=>a.kind==='contribution').id)");
 assert.match(elem('#details').innerHTML,/Complete diff/);
 await run("run('approved',active.id)");
 assert.ok(run("state.actions.some(a=>a.status==='approved')"));
 await run("api('memory',{k:'test',text:'<img src=x onerror=alert(1)>'})");
 await run("run('page','Memory')");
 assert.ok(!elem('#view').innerHTML.includes('<img'));
 assert.ok(elem('#view').innerHTML.includes('&lt;img'));
 await run("run('emergency')");
 assert.equal(run('state.control'),'locked');
 console.log('PASS 8 views, review modal, approval, escaped memory and emergency stop');
})().catch(err=>{console.error(err);process.exitCode=1});
