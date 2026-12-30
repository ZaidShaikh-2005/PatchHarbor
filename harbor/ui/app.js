"use strict";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dt=t=>t?new Date(t*1000).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'Not scheduled';
const path={
 Overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 Discovery:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M6 10h8M10 6v8',
 Tasks:'M4 5h16v15H4zM8 2v6m8-6v6M4 10h16m-12 5 3 2 5-4',
 Approvals:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6',
 Growth:'M3 20h18M4 15l6-6 4 4 7-9m-7 0h7v7',
 Memory:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
 Activity:'M2 12h5l3-8 4 16 3-8h5',
 Settings:'M4 6h6m4 0h6M4 12h10m4 0h2M4 18h2m4 0h10M10 4h4v4h-4zM14 10h4v4h-4zM6 16h4v4H6z'};
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path[k]}"/></svg>`;
const button=(label,cmd,id='',cls='')=>`<button class="${cls}" data-do="${cmd}" data-id="${esc(id)}">${esc(label)}</button>`;
const tag=t=>`<span class="tag ${esc(t)}">${esc(t)}</span>`;
const empty=t=>`<div class="empty">${esc(t)}</div>`;
const pre=t=>`<pre>${esc(typeof t==='string'?t:JSON.stringify(t,null,2))}</pre>`;
const panel=(title,body,action='')=>`<section class="panel"><div class="panelTitle"><h2>${esc(title)}</h2>${action}</div>${body}</section>`;
const kpi=(title,n,note,k)=>`<div class="kpi"><div class="row">${esc(title)}${icon(k)}</div><div class="number">${esc(n)}</div><p>${esc(note)}</p></div>`;
const item=(title,sub,right='')=>`<div class="item"><div><h3>${esc(title)}</h3><p>${esc(sub)}</p></div>${right}</div>`;
const heading=(title,desc,tools='')=>`<div class="heading"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div><div class="tools">${tools}</div></div>`;
const go=name=>button('View all','page',name,'link');
let key=sessionStorage.getItem('harbor')||'',page='Overview',state,records=[],query='',lastAlert,toastTimer,busy=false,online=false;

async function api(path,body){
 const resp=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(resp.status===401){lock();throw Error('Check the dashboard key.');}
 if(!resp.ok)throw Error((await resp.json().catch(()=>({}))).error||'Request failed');
 return resp.json();
}
function lock(){key='';sessionStorage.removeItem('harbor');$('#shell').hidden=true;$('#login').hidden=false;$('dialog').close();$('#key').value='';state=null;}
function toast(text){clearTimeout(toastTimer);$('#toast').textContent=text;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,4000);}
function modal(title,html){$('#dialog-title').textContent=title;$('#details').innerHTML=html;$('dialog').showModal();$('dialog').scrollTop=0;}
function jobs(data){
 return data.map(j=>item((j.kind==='scan'?'Repository scan':j.repo)+' · #'+j.id,j.error||j.result.summary||j.stage,tag(j.state)+button('Details','job',j.id,'link'))).join('')||empty('Start a scan to build the queue.');
}
function reviews(list){
 return list.map(a=>item(a.title,a.kind+' · '+dt(a.created),tag(a.status)+button(a.status==='pending'?'Review':'View','action',a.id,'link'))).join('')||empty('No items to review.');
}
function events(n){
 return state.logs.slice(0,n).map(l=>item(l.text,l.topic+(l.job?' · task '+l.job:''),`<time>${dt(l.ts)}</time>`)).join('')||empty('No events yet.');
}
function resources(){
 const h=state.hardware;
 return `<div class="resource">`+Object.entries({CPU:h.cpu,RAM:h.ram,Storage:h.disk,GPU:h.gpu?.percent}).map(([k,v])=>`<div class="row"><span>${k}</span><b>${v==null?'Unavailable':v+'%'}</b></div><div class="meter"><div style="width:${Number(v)||0}%"></div></div>`).join('')+`<p>${h.cores} CPU threads · ${h.gb} GB RAM · ${h.free} GB free</p></div>`;
}
function controls(){
 const c=state.control;
 return c==='locked'?button('Reset emergency latch','reset'):(
 c==='running'?button('Run scan','scan','','primary')+button('Pause','pause'):button(c==='paused'?'Resume':'Start agent','start','','primary'))+
 (c!=='stopped'?button('Stop','stop'):'');
}
function overview(){
 const s=state, cfg=s.settings, queue=s.jobs.filter(j=>j.state==='running'||j.state==='queued'),pending=s.actions.filter(a=>a.status==='pending');
 const fixes=s.jobs.filter(j=>j.kind==='fix'&&j.state==='done'),proved=fixes.filter(j=>j.result.failed),tests=fixes.reduce((n,j)=>n+(j.result.tests||0),0);
 const failed=s.jobs.filter(j=>j.state==='failed').length;
 return '<div class="scenic localHero"><canvas class="harbor" aria-hidden="true"></canvas>'+
 heading('Overview','Your contribution queue, tests and decisions.',controls())+'</div>'+
 (s.sealed?'<div class="banner"><strong>Offline sandbox</strong> Synthetic GitHub data. Approvals stay local. Publishing is locked.</div>':'<div class="banner"><strong>GitHub · Read only</strong> Public work stays in your review queue. Delivery is disabled.</div>')+
 `<div class="kpis">${kpi('Opportunities',s.opportunities.length,s.repos.length+(s.repos.length===1?' repository tracked':' repositories tracked'),'Discovery')}
 ${kpi('Tested fixes',fixes.length,proved.length+(proved.length===1?' bug reproduced':' bugs reproduced'),'Tasks')}
 ${kpi('For review',pending.length,'Requires your decision','Approvals')}
 ${kpi('Active tasks',queue.length,failed+' need attention','Activity')}</div>
 <div class="grid"><div class="stack">
 ${panel('Review inbox',reviews(pending.slice(0,4)),go('Approvals'))}
 ${panel('Work queue',jobs(s.jobs.slice(0,4)),go('Tasks'))}
 ${panel('Recent activity',events(4),go('Activity'))}
 </div><div class="stack">
 ${panel('Agent status',item('Execution mode',cfg.mode+' · '+(cfg.sync?'sync enabled':'sync off'))+item('Model',cfg.provider==='rules'?'Offline comparison rules':cfg.provider+' · '+cfg.large)+item('Next scan',dt(s.next)+' · '+cfg.daily_limit+' fixes per day'),tag(s.control))}
 ${panel('Test evidence',`<div class="proof"><div><p>Before · failed</p><b>${proved.reduce((n,j)=>n+j.result.failed,0)}</b></div><div><p>After · run</p><b>${tests}</b></div></div><p>Completed fixes in the latest 80 tasks.</p>`)}
 ${panel('System resources',resources(),go('Settings'))}
 </div></div>`;
}
function discovery(){
 return heading('Discovery','Ranked by skill match, recent activity and contribution history.',button('Run scan','scan','','primary'))+
 `<div class="stack">${panel('Open opportunities',state.opportunities.map((i,index)=>item(i.title,i.key+' · '+i.language+' · '+i.difficulty+' · ~'+i.minutes+' min · '+i.match.join(', ')+(i.eligible?'':' · review only'),`<span class="score">${i.score}</span>`+(i.eligible?button('Queue','fix',i.key):button('Inspect','issue',index)))).join('')||empty('Run a scan or adjust the discovery filters.'))}
 ${panel('Repository watch',state.repos.map(r=>item(r.repo,r.topics.join(' · '),esc(r.stars)+' stars · '+esc(r.stars_per_day)+' per day since creation')).join('')||empty('No active repositories.'))}</div>`;
}
function tasks(){
 return heading('Tasks','Open any task for the issue, progress, checks and logs.',controls())+
 `<div class="stack">${panel('Jobs',jobs(state.jobs))}${panel('Pull requests',state.pulls.map(p=>item(p.repo+' #'+p.number,p.notes.join(' · '),tag(p.status)+(p.notes.length&&p.status==='open'?button('Prepare revision','feedback',p.action):''))).join('')||empty('No pull requests submitted.'))}
 ${panel('Workers',state.workers.map(w=>item(w.id,w.role+' · '+w.model+' · '+dt(w.seen),tag(state.now-w.seen<45?'online':'offline'))).join('')||empty('No worker heartbeat yet.'))}</div>`;
}
function growth(){
 const g=state.growth,m=g.metrics||{},history=state.metrics;
 const chart=k=>{
  if(history.length<2)return empty('A second snapshot will show the trend.');
  const a=history.map(row=>row.data[k]),lo=Math.min(...a),hi=Math.max(...a);
  return `<svg class="chart" viewBox="0 0 400 80" role="img" aria-label="${k} range ${lo} to ${hi}"><polyline fill="none" stroke="var(--accent)" stroke-width="3" points="${a.map((v,i)=>[5+390*i/(a.length-1),72-(v-lo)*64/Math.max(1,hi-lo)].join(',')).join(' ')}"/></svg><p>${dt(history[0].ts)} → ${dt(history.at(-1).ts)} · ${a[0]} → ${a.at(-1)}</p>`;
 };
 return heading('Growth','Private recommendations based on the sampled profile. Changes do not prove causation.')+
 `<div class="kpis">${kpi('Followers',m.followers??'–','Profile snapshot','Growth')}${kpi('Stars',m.stars??'–','Tracked projects','Discovery')}${kpi('Merged',m.merged??0,'Tracked contributions','Tasks')}${kpi('Drafts',state.drafts.length,'Local only','Approvals')}</div>
 <div class="cols">${panel('Followers',chart('followers'))}${panel('Stars',chart('stars'))}</div><div class="stack">
 ${panel('Weekly goals',(g.weekly||[]).map((v,i)=>item((i+1)+'. '+v,'')).join('')||empty('Scan to build a strategy.'))}
 ${panel('Activity between snapshots',(g.intervals||[]).map(v=>item(dt(v.from)+' to '+dt(v.to),v.decisions+' approvals, '+v.merges+' merges, '+v.followers+' follower change, '+v.stars+' tracked star change')).join('')||empty('Waiting for a second observation.'))}
 ${panel('Project improvements',(g.profile||[]).map(p=>item(p.repo,p.description+' Topics: '+p.topics.join(', ')+' · README: '+(p.missing.join(', ')||'covered'),g.pins.includes(p.repo)?tag('pin candidate'):'')).join(''))}
 ${panel('Relevant communities',[...(g.opportunities||[]).map(d=>item(d.venue+' · '+d.title,d.advice+' '+d.url)),...(g.communities||[]).map(c=>item(c.repo,c.action))].join('')||empty('No matches.'))}
 ${panel('Draft library',state.drafts.map((d,i)=>item(d.title,d.venue,button('Preview','draft',i,'link'))).join('')||empty('No drafts yet.'))}</div>`;
}
function memory(){
 return heading('Memory','Search, edit or remove personal notes. Sharing is off by default.',button('New note','note','','primary'))+
 panel('Stored knowledge',`<form id="search" class="row"><div class="spacer"><input name="q" placeholder="Search by topic" aria-label="Query" value="${esc(query)}"></div><button>Search</button></form>`+records.map((r,i)=>item(r.k,r.text.slice(0,200)+(r.similarity!=null?' · Similarity '+r.similarity:''),tag(r.share?'shared':'local')+button('Edit','note',i))).join(''));
}
const choices={provider:['rules','ollama','llama.cpp','compatible'],mode:['local','hybrid','cloud'],difficulty:['any','easy','medium','hard'],sandbox:['auto','bubblewrap','docker']};
const names={small:'Review model',large:'Coding model',allow_inference:'Use an AI model',allow_tests:'Run isolated tests',sync:'Share eligible jobs with workers',min_people:'Minimum contributors',min_response:'Response score minimum',test_mb:'Test RAM limit (MB)',quiet_from:'Quiet hours start (0–23)',quiet_until:'Quiet hours end (0–23)',max_minutes:'Estimated time limit (min)',guidelines:'Require contribution guide',owner:'GitHub owner',goal:'Professional goal',browser:'Browser alerts',desktop:'Windows alerts'};
function settings(){
 const s=state.settings;
 function field(k){
  const v=s[k],label=names[k]||k[0].toUpperCase()+k.slice(1).replaceAll('_',' ');
  if(typeof v==='boolean')return `<label class="check"><input type="checkbox" name="${k}" ${v?'checked':''} ${(['allow_alerts','allow_remote_ai','allow_publish','telegram','email'].includes(k)||state.sealed&&['allow_github','desktop'].includes(k))?'disabled':''}>${esc(label)}</label>`;
  return `<label>${esc(label)}${choices[k]?`<select name="${k}">${choices[k].map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select>`:`<input name="${k}" value="${esc(v)}" type="${typeof v==='number'?'number':'text'}">`}</label>`;
 }
 const group=(n,keys,note='')=>panel(n,'<div class="formgrid">'+keys.split(' ').map(field).join('')+'</div><p>'+esc(note)+'</p>');
 return heading('Settings','Saving changes interrupts active leases. Incomplete tasks return to the queue.')+
 `<form id="config" class="stack"><div>${button('Save settings','save','','primary')}</div>
 ${group('Execution & schedule','mode sync interval_minutes daily_limit quiet_from quiet_until prefer_seconds retries auto_fix','Hybrid and cloud require a worker and sync. Quiet hours use the coordinator clock.')}
 ${group('Models & resources','provider sandbox small large semantic embedding cpu_percent ram_percent context max_tokens test_seconds test_mb','Suggested model size: '+state.hardware.recommend+'. This is a RAM estimate. No downloads are triggered.')}
 ${group('Permissions','allow_tests allow_inference allow_github allow_publish allow_remote_ai allow_alerts','Publishing, external alerts and remote AI are locked. Local model servers must already be running.')}
 ${group('Profile & ranking','owner skills languages style goal stack difficulty min_stars max_stars min_people max_age_days min_response max_minutes guidelines')}
 ${group('Notifications','browser desktop email telegram milestone','External alerts need separate approval. Browser alerts require an open dashboard.')}
 <div><button class="primary">Save settings</button></div></form>`;
}
function render(){
 const s=state; if(!s)return;
 const n=s.actions.filter(a=>a.status==='pending').length;
 $('nav').innerHTML=Object.keys(path).map(k=>`<button class="${page===k?'active':''}" data-do="page" data-id="${k}">${icon(k)}${k}${k==='Approvals'&&n?`<span>${n}</span>`:''}</button>`).join('');
 $('#network').innerHTML=`<i class="dot ${online?'good':''}"></i>${online?'Connected':'Offline'}<p>${s.sealed?'Sandbox':esc(s.profile)} · ${esc(s.settings.mode)}</p>`;
 $('#crumb').innerHTML='<span class="muted">Workspace &nbsp; /</span> <b>'+esc(page)+'</b> '+tag(s.control);
 const views={Overview:overview,Discovery:discovery,Tasks:tasks,Growth:growth,Settings:settings,Memory:memory,
  Approvals:()=>heading('Approvals','Decisions bind to the exact content shown. Approval alone sends nothing.')+panel('All proposals',reviews(s.actions)),
  Activity:()=>heading('Activity','Recent events, notifications and inference usage.')+'<div class="stack">'+panel('Inference',s.usage.map(x=>item(x.model,x.calls+' calls · '+x.hits+' cache hits · '+x.tokens+' reported tokens')).join('')||empty('No AI calls recorded.'))+panel('Event log',events(140))+'</div>'};
 const view=$('#view'),hero=view.querySelector?.('.localHero canvas');
 view.innerHTML=views[page]();
 const canvas=view.querySelector?.('.localHero canvas');
 if(canvas){
  if(hero)canvas.replaceWith(hero);
  else window.harborWorld.observe(canvas);
 }
}
async function refresh(force=true){
 if(!key)return;
 if(busy){if(force)setTimeout(()=>refresh(true),200);return;}
 busy=true;
 try{
  const next=await api('state');if(!key)return;state=next;online=true;
  $('#login').hidden=true;$('#shell').hidden=false;sessionStorage.setItem('harbor',key);
  const alert=state.logs.find(l=>l.alert);
  if(alert&&lastAlert&&alert.id>lastAlert&&state.settings.browser&&'Notification'in window&&Notification.permission==='granted')new Notification('PatchHarbor',{body:'An update is ready in your dashboard.'});
  lastAlert=alert?.id||lastAlert||-1;
  if(force&&page==='Memory')records=await api('memory?q='+encodeURIComponent(query));
  if(force||!['Settings','Memory'].includes(page))render();
 }catch(e){online=false;$('#login-error').textContent=e.message;if(state){$('#network').textContent='Offline · reconnecting';}}
 finally{busy=false;}
}
function download(filename,text){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
let active;
async function openAction(id){
 const a=active=await api('action/'+id),p=a.payload;
 const diff=p.diff?.split('\n').map(l=>`<span class="${l.startsWith('+')?'plus':l.startsWith('-')?'minus':''}">${esc(l)}</span>`).join('\n');
 let contents=tag(a.status)+' '+esc(a.kind)+' · expires '+dt(a.expires)+pre(p.body);
 if(diff)contents+=item(p.fork+' → '+p.repo,p.branch+' → '+p.base)+`<h3>Complete diff</h3><pre class="diff">${diff}</pre>`+pre(p.review+'\n'+p.alternatives)+
 '<details><summary>Before and after logs</summary>'+pre(p.baseline.log)+pre(p.after.log)+'</details>'+button('Save Git patch','patch');
 contents+='<details><summary>Full proposal and fingerprint</summary>'+pre(a.digest)+pre(p)+'</details>'+pre(a.note||'No reviewer notes.');
 if(a.status==='pending')contents+=' <label>Review note<textarea id="reviewnote"></textarea></label><div class="tools">'+button('Approve','approved',id,'primary')+button('Request changes','changes',id)+button('Reject','rejected',id,'danger')+'</div>';
 if(a.status==='approved'&&a.kind==='draft')contents+=button('Export approved text','text');
 if(a.status==='approved'&&state.delivery===true&&!p.local_only&&a.kind!=='draft')contents+=button('Confirm external delivery','dispatch',id,'danger');
 modal(p.title,contents);
}
async function run(cmd,id){
 const post=(k,v={})=>api(k,v);
 if(cmd==='page'){page=id;$('aside').classList.remove('open');window.scrollTo(0,0);render();return refresh();}
 if(cmd==='menu')return $('aside').classList.toggle('open');
 if(cmd==='logout')return lock();
 if(cmd==='close')return $('dialog').close();
 if(cmd==='save')return $('#config').requestSubmit();
 if(cmd==='export')return download('PatchHarbor-report.json',JSON.stringify(await api('export'),null,2));
 if(cmd==='job'){
  const j=await api('job/'+id);
  return modal('Task '+id+' · '+j.stage,(j.state==='failed'?button('Retry','retry',id):'')+pre(j.error||j.result.summary||j.stage)+'<h3>Checkpoint</h3>'+pre(j.checkpoint)+'<details><summary>Issue and snapshot</summary>'+pre(j.data)+'</details>');
 }
 if(cmd==='issue'){const i=state.opportunities[Number(id)];
  const url='https://github.com/'+i.repo+'/issues/'+i.number;
  return modal(i.title,(state.sealed?pre(url):'<a class="btn" target="_blank" rel="noreferrer" href="'+esc(url)+'">Open on GitHub</a>')+pre(i.screening||'Check contribution policy, linked PRs and language support.')+pre(i));}
 if(cmd==='action')return openAction(id);
 if(cmd==='patch')return download('issue-'+active.payload.number+'.patch',active.payload.patch);
 if(cmd==='text')return download('draft.txt',active.payload.body);
 if(cmd==='draft'){
  const d=state.drafts[id];return modal(d.title,pre(d.venue+' · '+d.disclosure)+`<textarea rows="13" id="copy">${esc(d.body)}</textarea>`+button('Queue for review','queue',id));
 }
 if(cmd==='note'){
  const r=id===''?{}:records[id];
  return modal('Memory record',`<label>Key<input id="mk" value="${esc(r.k)}" ${r.k?'readonly':''}></label><label>Repository (optional)<input id="mr" value="${esc(r.repo)}"></label><label>Note<textarea id="mt">${esc(r.text)}</textarea></label><label class="check"><input type="checkbox" id="ms" ${r.share?'checked':''}>Allow sharing with eligible workers</label>`+button('Save note','remember','','primary')+(r.k?button('Delete','forget','','danger'):''));
 }
 if(cmd==='remember'||cmd==='forget'){
  const k=$('#mk').value;if(cmd==='forget'&&!confirm('Delete memory record '+k+'?'))return;
  await post('memory',{k,repo:$('#mr').value,text:$('#mt').value,share:$('#ms').checked,delete:cmd==='forget',confirm:k});
 }else if(cmd==='queue')await post('draft',{digest:state.drafts[id].title,body:$('#copy').value});
 else if(['approved','rejected','changes'].includes(cmd))await post('decide',{id,status:cmd,digest:active.digest,note:$('#reviewnote').value});
 else if(cmd==='dispatch'){if(!confirm('Send this exact approved proposal externally?'))return;await post('dispatch',{id,digest:active.digest});}
 else if(cmd==='scan')await post('scan');
 else if(cmd==='fix')await post('fix',{key:id});
 else if(cmd==='retry'||cmd==='feedback')await post(cmd,{id});
 else if(['start','stop','pause','emergency','reset'].includes(cmd))await post('control',{command:cmd,scan:cmd==='start'&&state.control==='stopped'});
 $('dialog').close();toast('Saved · '+cmd);await refresh();
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-do]');if(!b)return;
 e.preventDefault();try{await run(b.dataset.do,b.dataset.id);}catch(err){if($('dialog').open)alert(err.message);else toast(err.message);}
});
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target;
 try{
  if(f.id==='signin'){key=$('#key').value.trim();$('#key').value='';await refresh();}
  if(f.id==='search'){query=f.elements.q.value;await refresh();}
  if(f.id==='config'){
   const patch={};for(const el of f.elements)if(el.name&&!el.disabled)patch[el.name]=el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:el.value;
   if(patch.browser&&('Notification'in window)&&Notification.permission!=='granted')patch.browser=await Notification.requestPermission()==='granted';
   await api('settings',patch);toast('Settings saved');await refresh();
  }
 }catch(err){toast(err.message);}
});
refresh();setInterval(()=>refresh(false),3500);
