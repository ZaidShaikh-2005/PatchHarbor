'use strict';
const $=selector=>document.querySelector(selector);
const {load,store}=window.harborWorld;
const esc=s=>String(s??'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[x]));
const paths={
  discover:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16 8l-2 6-6 2 2-6z',
  saved:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  review:'M7 7 2 12l5 5m10-10 5 5-5 5M14 4l-4 16',
  growth:'M3 20h18M4 15l6-6 4 4 7-9m-7 0h7v7',
  guide:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5 2.3Q12 12.5 12 14m0 3h.01',
  close:'M6 6l12 12M18 6 6 18',filter:'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h4m4 0h10M6 4h4v4H6zM14 10h4v4h-4zM7 16h4v4H7z',
  scan:'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M2 12h20',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  issue:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  comments:'M21 15a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z',
  pc:'M3 3h18v13H3zM12 16v5m-5 0h10M7 7l3 2-3 2m6 0h3',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
  github:'M12 1C5.92 1 1 5.94 1 12c0 4.85 3.15 8.97 7.52 10.43.55.1.75-.24.75-.53v-2.04c-3.06.67-3.7-1.28-3.7-1.28-.5-1.28-1.23-1.62-1.23-1.62-1-.68.08-.67.08-.67 1.1.08 1.68 1.14 1.68 1.14.98 1.68 2.57 1.2 3.2.92.1-.7.39-1.2.7-1.47-2.44-.28-5-1.22-5-5.44 0-1.2.42-2.18 1.13-2.95-.11-.28-.49-1.4.11-2.91 0 0 .93-.3 3.03 1.13a10.5 10.5 0 0 1 5.5 0c2.1-1.43 3.02-1.13 3.02-1.13.6 1.52.23 2.63.11 2.91.71.77 1.14 1.75 1.14 2.95 0 4.23-2.58 5.15-5.03 5.43.4.34.75 1.02.75 2.06v2.99c0 .29.2.64.76.53A11 11 0 0 0 12 1Z'
};
function icon(k){return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${k==='github'?'currentColor':'none'}" stroke="currentColor" stroke-width="${k==='github'?0:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
let hinglish=load('language','en')==='hi';
const tr=(en,hi)=>hinglish?hi:en;
$('#language').value=hinglish?'hi':'en';
const project='https://github.com/ZaidShaikh-2005/PatchHarbor';
const repoPattern=/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i;
const validRepo=r=>typeof r==='string'&&repoPattern.test(r)&&!r.includes('..')&&!r.endsWith('.');
const validItem=i=>validRepo(i?.repo)&&Number.isSafeInteger(i.number)&&i.number>0&&typeof i.title==='string'&&Array.isArray(i.labels);
const key=i=>i.repo+'#'+i.number;
const url=i=>'https://github.com/'+i.repo+'/issues/'+i.number;
const external=(href,txt,css='')=>`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="${css}">${esc(txt)}</a>`;
const stamp=d=>Number.isNaN(new Date(d).getTime())?'':new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const labels=['good first issue','help wanted','bug','documentation','any'];
const languages=['Python','JavaScript','TypeScript','Java','C++','C','Go','Rust','Kotlin','PHP','Ruby','Swift','Any'];
const defaults=()=>({language:'Python',label:labels[0],repo:''});
const options=(list,val)=>list.map(v=>`<option${v===val?' selected':''}>${esc(v)}</option>`).join('');
let saved=[];
try{saved=JSON.parse(load('queue','[]')).filter(validItem)}catch{}
let page,items=[],visible=[],filters=defaults(),current=null,search='',sort='recent',loading=false;
let source='',warning='',timer,scanId=0,dialogId=0,openItem,patchText='',profileName='';
function toast(msg){
  $('#toast').textContent=msg;$('#toast').hidden=false;clearTimeout(timer);
  timer=setTimeout(()=>$('#toast').hidden=true,3700);
}
function modal(title,html){
  dialogId++;$('#modalTitle').textContent=title;$('#content').innerHTML=html;
  $('dialog').showModal();$('dialog').scrollTop=0;
}
function showGuide(){
  modal(tr('How to use PatchHarbor','PatchHarbor kaise use karein'),`
  <h3>${tr('Find your first issue','Pehla issue dhoondo')}</h3>
  <ol><li>${tr('In Discover, choose a language and label. Leave the repository blank to search across GitHub.','Discover mein language aur label chuno. Sabhi repos ke liye repository box khaali rakho.')}</li>
  <li>${tr('Run scan checks public, unassigned issues. Open a title to read the report and check the project rules on GitHub.','Run scan dabao. Kisi issue ka title kholo aur GitHub par project ke rules check karo.')}</li>
  <li>${tr('Bookmarks sync to your cloud account while signed in. Guest bookmarks stay on this device. In Dashboard, sign in with GitHub. Open an issue and choose Basic Free or Advanced AI (OpenRouter). Review the proposal before approving a public pull request.','Login ke baad bookmarks cloud mein save hote hain. Dashboard mein GitHub login karo. Issue kholkar Basic Free ya Advanced AI (OpenRouter) chuno. Public PR approve karne se pehle diff padho.')}</li></ol>
  <h3>${tr('Run the private agent on Windows','Windows par private agent chalao')}</h3>
  <p>${tr('Install Git and Python 3.12. Extract the ZIP, run Setup-Windows.cmd and enter your GitHub username. Setup downloads a local model. Keep about 2 GB free.','Git aur Python 3.12 install karo. ZIP extract karke Setup-Windows.cmd chalao aur GitHub username daalo. Model download ke liye lagbhag 2 GB khaali rakho.')}</p>
  <p>${tr('Paste the key only at http://127.0.0.1:8765 on your PC. Start the agent if stopped. Use Discovery, Tasks and Approvals there. Linux containers and a local python:3.12-slim image are required for isolated Windows tests.','Key sirf apne PC par http://127.0.0.1:8765 mein paste karo. Ruka ho toh Start agent dabao. Discovery, Tasks aur Approvals wahin milenge. Tests ke liye Docker Linux aur local python:3.12-slim image chahiye.')}</p>
  <p>${tr('The web queue is separate. Only the approval button can submit a pull request.','Web queue alag hai. Approval dabane par hi pull request jayegi.')}</p>
  <div class="row">${external(project+'/archive/refs/heads/main.zip','Download ZIP','btn primary')}${external(project+'/blob/main/docs/WINDOWS.md','Windows guide','btn')}${external(project,'GitHub','btn')}</div>`)
}
async function github(path){
  const resp=await fetch('https://api.github.com'+path,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!resp.ok){
    if(resp.status===429||resp.status===403)throw Error(tr('GitHub limited these requests. Try again later.','GitHub ki limit aa gayi. Thodi der baad try karo.'));
    if(resp.status===404||resp.status===422)throw Error(tr('Check the public GitHub name and try again.','Public GitHub naam check karke phir try karo.'));
    throw Error('GitHub HTTP '+resp.status);
  }
  return resp.json();
}
function explain(err){
  return err.name==='TypeError'||err.name==='TimeoutError'?tr('GitHub could not be reached. Check your connection and retry.','GitHub se connection nahi hua. Internet check karke dobara try karo.'):err.message;
}
function render(){
  page=['saved','review','growth','dashboard'].includes(location.hash.slice(1))?location.hash.slice(1):'discover';
  const pages={
    discover:[tr('Discover','Dhoondo'),tr('Issue explorer','Issue dhoondo'),tr('Find open GitHub issues that match your skills.','Apni skills ke hisaab se open GitHub issues dhoondo.')],
    saved:[tr('Saved','Saved'),tr('Saved issues','Saved issues'),tr('Pick up where you left off with bookmarks and notes.','Bookmarks aur notes se kaam aage badhao.')],
    review:[tr('Review','Review'),tr('Patch review','Patch dekho'),tr('Inspect a Git diff on this device. Files stay in this tab.','Git diff yahin dekho. File is tab se bahar nahi jayegi.')],
    dashboard:[tr('Dashboard','Dashboard'),tr('My workspace','Mera workspace'),tr('Cloud bookmarks, suggested fixes and pull requests.','Cloud bookmarks, fixes aur pull requests.')],
    growth:['Growth',tr('Profile stats','Profile dekho'),tr('Check a public profile and its most recently updated projects.','Public profile aur recently updated projects dekho.')]
  };
  document.documentElement.lang=hinglish?'hi-Latn':'en';
  $('nav').innerHTML=Object.entries(pages).filter(([id])=>id!=='dashboard').map(([id,[label]])=>`<a href="#${id}" ${page===id?'aria-current="page"':''}>${icon(id)}${label}</a>`).join('');
  $('#title').textContent=pages[page][1];$('#lead').textContent=pages[page][2];
  $('#context').innerHTML=page==='dashboard'||(page==='saved'&&account)?icon('github')+' '+(account?esc(account.login):'PatchHarbor'):page==='review'||page==='saved'?icon('pc')+' '+tr('This browser','Isi browser mein'):icon('github')+' GitHub &nbsp;·&nbsp; '+tr('Read only','Read only');
  $('#privacy').textContent=account?tr('Bookmarks and notes sync to your cloud account.','Bookmarks aur notes cloud mein sync hote hain.'):tr('Notes and bookmarks stay in this browser.','Notes aur bookmarks isi browser mein rahenge.');
  accountHeader();
  $('#workspace').innerHTML=page==='dashboard'?dashboard():page==='growth'?growth():page==='review'?review():explorer();
  if(page==='dashboard'&&account?.github){checkRepoAccess();startAutopilot();runAutopilot();}
  if(page==='discover'||page==='saved')list();
  if(page==='review'&&patchText)showPatch();
}
function filterButtons(){
  return labels.map(v=>`<button type="button" data-action="label" data-value="${v}" aria-pressed="${v===filters.label}">${v==='any'?tr('Any label','Sabhi labels'):v[0].toUpperCase()+v.slice(1)}</button>`).join('');
}
function explorer(){
  const discover=page==='discover';
  const filter=`<aside class="side">
    <div id="mobileFilters"><button data-action="filters" aria-expanded="false" aria-controls="filters">${icon('filter')} Filters</button><button class="primary scan" data-action="scan"></button></div>
    <form id="filters" class="panel">
      <div class="line"><h2 class="subtitle">${icon('filter')} ${tr('Scan filters','Scan filters')}</h2><button class="link" type="button" data-action="reset">Reset</button></div>
      <label>${tr('Language','Coding language')}<select id="lang">${options(languages,filters.language)}</select></label>
      <fieldset><legend>${tr('Issue label','Issue ka label')}</legend><div class="options">${filterButtons()}</div></fieldset>
      <label>${tr('Repository (optional)','Repository (optional)')}<input type="text" id="repo" autocomplete="off" spellcheck="false" placeholder="owner/repository" maxlength="140" value="${esc(filters.repo)}"></label>
      <button class="primary scan" type="submit"></button>
    </form>
    <button class="panel install" data-action="guide">${icon('pc')}<div>${tr('Run the local agent','PC par agent chalao')}<span>${tr('Setup & usage guide','Setup aur use karne ka tarika')}</span></div></button>
  </aside>`;
  return `<div class="${discover?'layout':''}">${discover?filter:''}
   <section class="results">
    <div class="line result-head"><h2 class="subtitle">${discover?tr('Open issues','Open issues'):tr('Bookmarks','Bookmarks')} <span id="count" class="count"></span></h2>
    <div class="row"><label class="search">${icon('search')}<input type="search" id="query" autocomplete="off" placeholder="${tr('Search','Dhoondo')}" aria-label="Search results" value="${esc(search)}"></label>
    <select aria-label="Sort issues" id="sort"><option value="recent" ${sort==='recent'?'selected':''}>${tr('Recent','Latest')}</option><option value="quiet" ${sort==='quiet'?'selected':''}>${tr('Fewest replies','Kam replies')}</option><option value="repo" ${sort==='repo'?'selected':''}>Repo A–Z</option></select></div></div>
    <div id="status" role="status"></div><div id="error" role="alert" hidden></div><div id="list"></div></section></div>`;
}
function chip(v){
 const col=({'good first issue':'easy','help wanted':'help',bug:'bug',documentation:'docs'})[v.toLowerCase()];
 return `<span class="chip ${typeof col==='string'?col:''}">${esc(v)}</span>`;
}
function row(i,n){
 const marked=saved.some(r=>key(i)===key(r)), label=marked?tr('Remove bookmark','Bookmark hatao'):tr('Save issue','Issue save karo');
 return `<article class="issue panel">
  <span class="status-icon">${icon('issue')}</span>
  <div><div class="meta"><span class="repo">${esc(i.repo)}</span><span class="num">#${i.number}</span><span class="date">· &nbsp;${esc(stamp(i.updated))}</span></div>
  <h3><button data-action="detail" data-index="${n}">${esc(i.title)}</button></h3>
  <div class="tags">${i.lang&&i.lang!=='Any'?`<span class="tag-lang"><i></i>${esc(i.lang)}</span>`:''}${i.labels.slice(0,4).map(v=>chip(String(v))).join('')}<span class="comments" title="Comments">${icon('comments')} ${Number(i.comments)||0}</span></div>
  ${page==='saved'&&i.note?`<p class="notes">${esc(i.note)}</p>`:''}</div>
  <button class="square save" data-action="save" data-index="${n}" aria-pressed="${marked}" aria-label="${label} #${i.number}" title="${label}">${icon('saved')}</button>
 </article>`
}
function list(){
 if(!$('#list'))return;
 const discover=page==='discover';
 const q=search.toLowerCase().trim();
 visible=(discover?items:saved).filter(i=>[key(i),i.title,i.note,...i.labels].join(' ').toLowerCase().includes(q));
 visible.sort((a,b)=>sort==='quiet'?a.comments-b.comments:sort==='repo'?a.repo.localeCompare(b.repo):Date.parse(b.updated)-Date.parse(a.updated));
 $('#count').textContent=visible.length;
 $('#status').innerHTML=icon(discover?'clock':'saved')+esc(discover?(loading?tr('Scanning public GitHub issues…','GitHub scan ho raha hai…'):source):(account?tr('Saved to your account','Account mein saved'):tr('Saved on this browser','Isi browser par saved')));
 $('#error').hidden=!discover||!warning;
 $('#error').textContent=warning;
 document.querySelectorAll('.scan').forEach(b=>{b.disabled=loading;b.innerHTML=icon('scan')+(loading?tr('Scanning…','Scan chal raha hai…'):tr('Run scan','Scan karo'))});
 $('#list').innerHTML=visible.map(row).join('')||`<div class="panel empty">${loading&&discover?tr('Checking GitHub…','GitHub check ho raha hai…'):q?tr('No results match your search.','Koi match nahi mila.'):discover?tr('No issues found. Try a different label or repository.','Koi issue nahi mila. Filter badal kar scan karo.'):tr('Bookmark an issue in Discover to keep it here.','Dhoondo mein kisi issue ka bookmark dabao.')}${!discover&&!q?'<p><a class="btn" href="#discover">'+tr('Discover issues','Issues dhoondo')+'</a></p>':''}</div>`;
}
function queryFor(f){
 return ['is:open','is:issue','is:public','archived:false','no:assignee',f.language!=='Any'?'language:'+f.language:'',f.label!=='any'?'label:"'+f.label+'"':'',f.repo?'repo:'+f.repo:''].filter(Boolean).join(' ');
}
async function scan(){
 if(loading)return;
 const f={...filters,repo:filters.repo.trim()};
 if(f.repo&&!validRepo(f.repo))return toast(tr('Use owner/repository, for example pallets/flask.','Naam aise daalo — pallets/flask'));
 const id=++scanId;loading=true;warning='';list();
 try{
   const data=await github('/search/issues?'+new URLSearchParams({q:queryFor(f),sort:'updated',order:'desc',per_page:'30'}));
   if(id!==scanId)return;
   items=data.items.filter(i=>!i.pull_request&&!i.locked&&!i.assignees?.length&&i.state==='open'&&!i.labels.some(l=>/claimed|in progress|duplicate|wontfix|covered.by.pr/i.test(l.name)))
    .map(i=>({repo:i.repository_url.split('/').slice(-2).join('/'),title:i.title,number:i.number,labels:i.labels.map(l=>l.name),lang:f.language,updated:i.updated_at,comments:i.comments,body:(i.body||'').slice(0,8000)})).filter(validItem);
   current=f;
   source=tr('GitHub checked at ','Scan hua ')+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+' · '+[f.repo,f.language,f.label].filter(Boolean).join(' · ');
   if(data.incomplete_results)source+=' · '+tr('Partial results','Partial results');
   if(page==='discover'){search='';$('#query').value='';$('#filters').classList.remove('open');$('[data-action=filters]').setAttribute('aria-expanded','false')}
 }catch(e){
   warning=explain(e)+' '+tr('Previous results are unchanged.','Pichhle results dikh rahe hain.');
 }finally{loading=false;list()}
}
async function persist(next, item, remove=false){
 if(account)return cloudBookmark(next,item,remove);
 try{localStorage.setItem('ph:queue',JSON.stringify(next));saved=next;list();return true}
 catch{alert(tr('Browser storage is full or disabled. Changes were not saved.','Browser storage full ya band hai. Save nahi hua.'));return false}
}
async function bookmark(i){
 if(saved.some(s=>key(s)===key(i))){
   if(saved.find(s=>key(s)===key(i)).note&&!confirm(tr('Remove this issue and its note?','Issue aur note hata dein?')))return;
   if(await persist(saved.filter(s=>key(s)!==key(i)),i,true))toast(tr('Bookmark removed','Bookmark hata diya'));
 }else if(await persist([i,...saved],i))toast(tr('Added to Saved','Saved mein add ho gaya'));
}
async function detail(i){
 openItem=i;
 const note=saved.find(s=>key(s)===key(i))?.note||'';
 modal(i.title,`<div class="meta">${external(url(i),key(i))} • ${esc(stamp(i.updated))}</div>
 <p>${tr('Check the latest discussion and contribution rules before starting.','Shuru karne se pehle latest discussion aur contribution rules dekho.')}</p>
 <pre id="issueText"></pre>
 <label class="field">${account?tr('Personal note · cloud','Apna note · cloud'):tr('Personal note · this browser','Apna note · browser')}<textarea id="note" maxlength="4000" placeholder="${tr('Reproduction steps, ideas or questions…','Steps ya ideas likho…')}">${esc(note)}</textarea></label>
 <div class="row"><button class="primary" data-action="note">${icon('saved')}${tr('Save issue & note','Issue aur note save karo')}</button>${external(url(i),'Open on GitHub','btn')}<button data-cloud="solve">${icon('review')} ${tr('Prepare fix','Fix taiyaar karo')}</button></div>`);
 const id=dialogId;
 let body=i.body;
 if(body===undefined){
   $('#issueText').textContent=tr('Loading issue…','Issue khul raha hai…');
   try{const d=await github('/repos/'+i.repo+'/issues/'+i.number);body=(d.state==='closed'?'[Closed] ':'')+(d.body||'').slice(0,8000)}
   catch{body=tr('Open on GitHub to read the full issue.','Pura issue GitHub par kholo.')}
 }
 if(id===dialogId)$('#issueText').textContent=body||tr('No description provided.','Description nahi hai.');
}
function review(){
 return `<section class="panel review-box">
 <h2>${tr('Review a patch','Patch file dekho')}</h2><p>${tr('Choose a .patch or .diff file up to 2 MB, or paste a unified diff. This viewer does not apply changes.','2 MB tak ki .patch ya .diff file chuno ya diff paste karo. Isse code change nahi hoga.')}</p>
 <input type="file" accept=".patch,.diff,.txt" id="patch" aria-label="Select a patch">
 <textarea id="pasted" aria-label="Paste diff" placeholder="diff --git a/file.py b/file.py">${esc(patchText)}</textarea>
 <div class="row"><button class="primary" data-action="review">${tr('Review diff','Diff dekho')}</button><button data-action="clear">${tr('Clear','Hatao')}</button></div>
 <div id="diff" aria-live="polite"></div></section>`;
}
function showPatch(){
 const lines=patchText.split(/\r?\n/);
 if(patchText.length>2000000||lines.length>30000||!lines.some(l=>l.startsWith('@@ '))){
  $('#diff').textContent=tr('Choose a unified text diff with up to 30,000 lines and at least one @@ hunk.','Unified diff chuno jisme @@ hunk ho aur 30,000 lines se kam hon.');return;
 }
 let add=0,del=0,inside=false;
 const html=lines.map(l=>{
   if(l.startsWith('@@ '))inside=true;
   if(l.startsWith('diff --git ')||l==='-- ')inside=false;
   if(inside&&l.startsWith('+')){add++;return '<span class="plus">'+esc(l)+'</span>'}
   if(inside&&l.startsWith('-')){del++;return '<span class="minus">'+esc(l)+'</span>'}
   return esc(l);
 }).join('\n');
 $('#diff').innerHTML=`<p><span class="plus">+${add} additions</span> &nbsp; <span class="minus">−${del} deletions</span></p><pre>${html}</pre>`;
}
function growth(){
 return `<section class="panel"><h2>${tr('Public GitHub profile','Public GitHub profile')}</h2>
 <p>${tr('Look up a username to see followers, repositories and recent projects.','Username se followers, repos aur recent projects dekho.')}</p>
 <form id="profile"><input class="field" id="username" required maxlength="39" aria-label="GitHub username" placeholder="GitHub username" value="${esc(profileName)}">
 <button class="primary field">${tr('Check profile','Profile dekho')}</button></form>
 <div id="profileResult" role="status"></div></section>`
}
async function profile(){
 const el=$('#profileResult'),name=$('#username').value.trim().replace(/^@/,'');
 if(!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(name)){el.textContent=tr('Enter a valid username.','Sahi username daalo.');return}
 profileName=name;
 const b=$('#profile button');b.disabled=true;
 el.textContent=tr('Checking GitHub…','GitHub check ho raha hai…');
 try{
  const [u,repos]=await Promise.all([github('/users/'+name),github('/users/'+name+'/repos?sort=updated&per_page=30')]);
  const publicRepos=repos.filter(r=>validRepo(r.full_name)&&!r.private);
  el.innerHTML=external('https://github.com/'+name,'@'+u.login)+`<div class="metrics">${[['Followers',u.followers],['Following',u.following],['Public repos',u.public_repos]].map(([k,v])=>`<div><b>${Number(v)}</b>${k}</div>`).join('')}</div>`+
   publicRepos.map(r=>`<div class="project"><div class="line">${external('https://github.com/'+r.full_name,r.name)}<span>★ ${Number(r.stargazers_count)}</span></div><p>${esc(r.description||r.language||'')}</p></div>`).join('');
 }catch(e){el.textContent=explain(e)}finally{b.disabled=false}
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const i=visible[Number(b.dataset.index)];
 switch(b.dataset.action){
 case 'guide':showGuide();break;
 case 'close':$('dialog').close();break;
 case 'scan':scan();break;
 case 'reset':filters=defaults();$('#lang').value=filters.language;$('#repo').value='';$('.options').innerHTML=filterButtons();break;
 case 'label':filters.label=b.dataset.value;document.querySelectorAll('.options button').forEach(btn=>btn.setAttribute('aria-pressed',btn===b));break;
 case 'filters':b.setAttribute('aria-expanded',$('#filters').classList.toggle('open'));break;
 case 'save':bookmark(i);break;
 case 'detail':detail(i);break;
 case 'note':
   if(await persist([{...openItem,note:$('#note').value.trim()},...saved.filter(r=>key(r)!==key(openItem))],{...openItem,note:$('#note').value.trim()})){
    $('dialog').close();toast(account?tr('Cloud bookmark saved','Cloud mein save hua'):tr('Saved in this browser','Is browser mein save ho gaya'));
   }break;
 case 'review':patchText=$('#pasted').value;showPatch();break;
 case 'clear':patchText='';$('#pasted').value='';$('#patch').value='';$('#diff').textContent='';break;
 }
});
document.addEventListener('input',e=>{
 if(e.target.id==='query'){search=e.target.value;list()}
 if(e.target.id==='repo')filters.repo=e.target.value;
 if(e.target.id==='pasted')patchText=e.target.value;
});
document.addEventListener('change',async e=>{
 const input=e.target;
 if(input.id==='lang')filters.language=input.value;
 if(input.id==='sort'){sort=input.value;list()}
 if(input.id==='language'){hinglish=input.value==='hi';store('language',input.value);render()}
 if(input.id==='patch'&&input.files.length){
  const file=input.files[0];
  if(file.size>2000000){input.value='';return toast(tr('Choose a patch under 2 MB.','2 MB se chhoti file chuno.'))}
  try{
    const text=await file.text();
    if(input.isConnected&&input.files[0]===file){patchText=text;$('#pasted').value=text;showPatch()}
  }catch{toast(tr('Cannot read that file.','File khul nahi paayi.'))}
 }
});
document.addEventListener('submit',e=>{
 e.preventDefault();
 if(e.target.id==='filters')scan();
 if(e.target.id==='profile')profile();
});
window.addEventListener('hashchange',()=>{search='';$('dialog').close();render();scrollTo(0,0)});
async function start(){
 await initCloud();
 render();
 try{
   const example=await (await fetch('./sample.json')).json();
   if(!current){
     items=example.filter(validItem).map(i=>({...i,lang:'Python'}));
     source=tr('Example snapshot · 30 Dec 2026 · Run scan to refresh','Sample · 30 Dec 2026 · Refresh ke liye scan karo');
     list();
   }
 }catch{}
 if(page==='discover'&&!loading&&!current)scan();
}
start();
