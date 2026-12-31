'use strict';
// The public explorer can still run as a static client without the Worker.
let account=null,configured=false,serverLive=false,fixes=[],loadError='',cloudBusy=false;
async function cloud(path,payload){
 const r=await fetch('/api/'+path,{method:payload?'POST':'GET',cache:'no-store',credentials:'same-origin',
  headers:payload?{'Content-Type':'application/json','X-PatchHarbor':'1'}:{},
  body:payload?JSON.stringify({...payload,account:account?.account}):undefined,signal:AbortSignal.timeout(['generate','autoscan'].includes(path)?160000:path==='submit'?145000:12000)});
 const j=await r.json();
 if(!r.ok)throw Error(j.error||'Request failed');
 return j;
}
async function initCloud(){
 try{
  const me=await cloud('me');
  serverLive=true;account=me.user;configured=me.ready;
  if(account){saved=[];await reloadBoard()}
 }catch{if(account)loadError='Unable to sync your dashboard. Reload before making changes.'}
}
async function reloadBoard(){
 const state=await cloud('dashboard');
 if(state.account!==account?.account)throw Error('Account changed. Please reload.');
 saved=state.saved.filter(validItem);fixes=state.fixes;
}
function accountHeader(){
 const a=$('#accountButton');
 a.classList.toggle('primary',!account);
 a.innerHTML=icon('github')+`<span>${account?tr('Dashboard','Dashboard'):tr('Sign in','Login')}</span>`;
 a.setAttribute('aria-label',account?'My dashboard':'Sign in');
 a.title=account?'Dashboard · '+account.login:'Login with GitHub';
}
const loginActions=()=>`<div class="cloud-actions">${configured?' <a class="btn primary" href="/auth/github" target="_top">'+icon('github')+' Login with GitHub</a>':serverLive?'<p class="muted">'+tr('GitHub login is waiting for the site owner to finish registration.','GitHub registration abhi pending hai.')+'</p>':'<p>Cloud services unavailable. You can still use guest mode.</p>'}
 ${serverLive&&!account?`<a class="btn" target="_top" href="${location.hostname.endsWith('.vercel.app')?'https://patchharbor-zaid.fancythistle128.chatgpt.site':''}/signin-with-chatgpt?return_to=%2F%23dashboard">Sign in with ChatGPT</a>`:''}</div>`;
let repoAccess=null,accessPromise=null;
async function checkRepoAccess(force=false){
 if(!account?.github)return;
 if(!force&&repoAccess&&Date.now()-repoAccess.time<60000)return;
 if(accessPromise)return accessPromise;
 accessPromise=cloud('access').then(result=>{
  if(result.account!==account?.account)throw Error();
  repoAccess={...result,time:Date.now()};
 }).catch(()=>{repoAccess={repos:[],status:'error',time:Date.now()}}).finally(()=>{
  accessPromise=null;
  const box=$('#repoAccess');if(box)box.innerHTML=repoStatus();
  if(!cloudBusy&&$('#fixQueue'))$('#fixQueue').innerHTML=queuePanel();
 });
 return accessPromise;
}
function publicAccessPanel(){
 if(!account?.publicPR)return '';
 const learn=external('https://github.com/settings/applications',tr('GitHub authorizations','GitHub permissions'));
 if(account.publicPR==='connected')return `<h3>${tr('One-click PRs','One-click PRs')}</h3>
 <strong class="connected">${tr('Public forks enabled','Public forks chalu hain')}</strong>
 <p class="small">${tr('Approve a fix to create or reuse a public fork and open its PR. Disconnect here to forget this grant, or revoke it on GitHub.','Approval ke baad hi public fork aur PR banega. Access hataane ke liye yahan disconnect ya GitHub par revoke karo.')} ${learn}</p>
 <button data-cloud="unlink-public">${tr('Disconnect public access','Public access hatao')}</button>`;
 return `<h3>${tr('One-click PRs','One-click PRs')}</h3>${connectPublic()}`;
}
function connectPublic(){
 return `<p class="small">${tr('Optional GitHub permission to read and write accessible public repositories. Saved encrypted for this account until disconnected or expired. Connecting never creates a fork or PR.','GitHub se accessible public repos ka read/write access milega. Permission account ke liye encrypted rahegi. Connect karne se fork ya PR nahi banega.')}</p>
 <a class="btn" target="_top" href="${location.hostname.endsWith('.vercel.app')?'/auth/github?state=public-pr':'/auth/publish'}" >${tr('Enable one-click PRs','One-click PRs chalu karo')}</a>`;
}
function repoStatus(){
 if(!repoAccess)return '<p>'+tr('Checking GitHub access…','GitHub access check ho raha hai…')+'</p>';
 const {repos,status,manage}=repoAccess;
 const hasRepos=repos.length>0;
 const hint=status==='error'?tr('Could not check GitHub. Refresh to retry.','GitHub check nahi hua. Refresh karo.'):
  status==='permissions'?tr('Check app permissions or suspension in GitHub.','GitHub mein app ki permissions check karo.'):
  status==='partial'?tr('Showing the first page of GitHub results.','GitHub ke pehle page ke results hain.'):
  tr('Select your own public repo or fork to submit a PR.','PR ke liye apna public repo ya fork chuno.');
 return (hasRepos?'<strong class="connected">'+tr('PR access verified','PR access verified')+'</strong><ul>'+repos.map(r=>'<li>'+external('https://github.com/'+r,r)+'</li>').join('')+'</ul>':'')+
  (!hasRepos||status==='partial'?'<p>'+hint+'</p>':'')+
  external(manage||account.install,manage?tr('Manage repositories','Repo access dekho'):'Choose repositories','btn');
}
// Autopilot runs when the signed-in workspace is open; each scan is bounded server-side.
let autoBusy=false,autoState='waiting',autoLast=0,autoError='',autoTimer=null;
const autoPref=k=>'ph-auto-'+account?.account+'-'+k;
function preference(k,defaultValue){try{return localStorage.getItem(autoPref(k))??defaultValue}catch{return defaultValue}}
function setPreference(k,v){try{localStorage.setItem(autoPref(k),v)}catch{}}
function autoEnabled(){return preference('enabled','yes')==='yes'}
function autoMode(){return account?.ai&&preference('mode','basic')==='ai'?'ai':'basic'}
function pendingFixes(){return fixes.filter(f=>f.stage==='review'&&Date.now()/1000-f.created<86400)}
function autoStatusText(){
 if(!autoEnabled())return tr('Paused. Your existing proposals are saved.','Pause hai. Purane fixes saved hain.');
 if(autoBusy)return tr('Searching GitHub and preparing a safe patch…','GitHub issues dhoondh kar fix ban raha hai…');
 if(autoState==='ready')return tr('New proposal ready for your approval.','Naya fix approval ke liye ready hai.');
 if(autoState==='cooldown')return tr('Recently scanned. Next scan runs automatically.','Abhi scan hua tha. Agla scan automatically hoga.');
 if(autoState==='queue-full')return tr('Review your current queue before scanning again.','Pehle queue ke fixes review karo.');
 if(autoState==='no-match')return tr('No reliable match this scan. Will search again automatically.','Is scan mein safe fix nahi mila. Dobara automatically dhoondhega.');
 if(autoError)return autoError;
 return tr('Ready to search automatically.','Automatically dhoondhne ke liye ready.');
}
function autoPanel(){
 const active=autoEnabled(),n=pendingFixes().length;
 return `<div class="line"><h2>${tr('Autopilot','Auto agent')}</h2><span class="chip ${active?'easy':''}">${active?tr('ON','ON'):tr('Paused','Paused')}</span></div>
 <p>${tr('Finds public issues, prepares changes and saves them for your approval. It never opens a PR automatically.','Khud public issues dhoondhta hai, fixes banata hai aur approval ke liye save karta hai. Khud PR nahi bhejta.')}</p>
 <div class="auto-metrics"><div><strong>${n}</strong><span>${tr('Awaiting approval','Approval pending')}</span></div><div><strong>${esc(autoMode()==='ai'?'AI + Basic':'Basic Free')}</strong><span>${tr('Fix mode','Fix mode')}</span></div></div>
 <div class="auto-status" role="status"><i class="${autoBusy?'scanning':''}"></i><span>${esc(autoStatusText())}</span></div>
 <label class="field">${tr('Automatic mode','Auto mode')}<select id="autoMode"><option value="basic" ${autoMode()==='basic'?'selected':''}>Basic Free · ₹0</option><option value="ai" ${autoMode()==='ai'?'selected':''} ${account.ai?'':'disabled'}>Basic + Advanced AI · Free models</option></select></label>
 <p class="small">${account.ai?tr('AI mode sends selected public issue and file context to OpenRouter. Only enable if you agree.','AI mode public issue aur file context OpenRouter ko bhejta hai. Agree ho tab enable karo.'):tr('For code, tests, accessibility and other complex fixes, connect OpenRouter in the sidebar.','Code, tests, accessibility aur complex fixes ke liye sidebar mein OpenRouter connect karo.')}</p>
 <div class="cloud-actions"><button data-cloud="auto-toggle" class="${active?'':'primary'}">${active?tr('Pause','Pause'):tr('Resume autopilot','Auto start karo')}</button><button data-cloud="auto-now" ${autoBusy||!active?'disabled':''}>${tr('Search now','Abhi dhoondo')}</button></div>
 <p class="small">${tr('Scans every 10 minutes while this dashboard is active, prioritizing your approved repos. Up to five pending proposals. Only your approval can publish a change.','Dashboard active ho toh har 10 minute scan. Pehle approved repos. Max 5 pending fixes. Tumhare approval par hi PR jayega.')} ${autoLast?tr('Last scan: ','Last scan: ')+esc(new Date(autoLast).toLocaleTimeString()):''}</p>`;
}
function diffPreview(diff){
 return '<pre class="change">'+diff.split('\n').map(line=>`<span class="${line.startsWith('+')?'plus':line.startsWith('-')?'minus':''}">${esc(line)}</span>`).join('\n')+'</pre>';
}
function inlineReview(f){
 const target=account.login+'/'+f.repo.split('/')[1];
 const fork=f.repo.toLowerCase()!==target.toLowerCase();
 const delegated=account.publicPR==='connected';
 const ready=f.login===account.login&&(delegated||repoAccess?.repos.some(r=>r.toLowerCase()===target.toLowerCase()));
 const action=ready?`<button type="button" class="primary" data-cloud="approve" data-id="${esc(f.id)}">${tr('Approve & submit PR','Approve karke PR bhejo')}</button>`:
  account.publicPR==='available'?connectPublic():`<p class="small">${repoAccess?tr('GitHub access is required for this destination.','Is repo ke liye GitHub ki permission chahiye.'):tr('Checking GitHub access…','GitHub access check ho raha hai…')}</p>`;
 return `<article class="queued-fix">
  <div class="line"><strong>${external('https://github.com/'+f.repo+'/issues/'+f.ticket.split('#')[1],f.ticket)}</strong><span class="chip">${f.mode==='basic'?'Basic Free':'Advanced AI'} · ${f.auto?'Auto':'Manual'}</span></div>
  <h3>${esc(f.title)}</h3><p>${esc(f.summary)}</p>
  ${diffPreview(f.diff)}
  <details><summary>${tr('PR description and branch','PR ka text aur branch')}</summary><p>${esc(target)} · ${esc(f.branch)}</p><pre>${esc(f.body)}</pre></details>
  <p>${fork&&delegated?tr('Approval creates or reuses your public fork','Approve karne par ye public fork banega ya reuse hoga')+' <b>'+esc(target)+'</b>. ':''}${tr('A new branch and commit will open a public PR targeting','Nayi branch aur commit se public PR jayega')} <b>${esc(f.repo)} · ${esc(f.base)}</b> (${esc(f.sha.slice(0,8))}).</p>
  <p class="small">${tr('Project restrictions are rechecked. Tests have not run. Workflows may run. No auto-merge.','Project restrictions dobara check hongi. Tests nahi chale hain. Workflows chal sakte hain. Auto-merge band hai.')}</p>
  <div class="cloud-actions">${action}<button type="button" data-cloud="open" data-id="${esc(f.id)}">${tr('Full review','Puri details')}</button></div>
 </article>`;
}
function queuePanel(){
 const pending=pendingFixes(),others=fixes.filter(f=>!pending.includes(f));
 const cards=rows=>rows.map(f=>pending.includes(f)&&f.diff&&f.approval?inlineReview(f):`<div class="cloud-job"><div><p>${esc(f.ticket)} · ${stamp(f.created*1000)}</p><h3>${esc(f.title)}</h3><span class="chip easy">${pending.includes(f)?tr('Approval pending','Approval pending'):esc(f.stage==='review'?'expired':f.stage)}</span> <span class="chip">${f.mode==='basic'?'Basic Free':'Advanced AI'}</span> <span class="chip">${f.auto?'Auto':'Manual'}</span></div>
 <button class="${pending.includes(f)?'primary':''}" data-cloud="open" data-id="${esc(f.id)}">${pending.includes(f)?tr('Review fix','Fix dekho'):'Details'}</button></div>`).join('');
 return `<div class="line"><h2>${tr('Approval queue','Approval queue')} · ${pending.length}</h2><button data-cloud="reload">Refresh</button></div>
 ${pending.length?cards(pending):`<p>${tr('No fixes waiting. Autopilot will add reliable proposals here, or prepare one manually below.','Abhi approval pending nahi hai. Auto agent yahan fixes add karega, ya neeche manual fix banao.')}</p>`}
 ${others.length?`<details class="history"><summary>${tr('Previous fixes and pull requests','Purane fixes aur PRs')} · ${others.length}</summary>${cards(others)}</details>`:''}`;
}
function refreshAutoUI(){
 const panel=$('#autoPanel'),queue=$('#fixQueue');
 if(panel)panel.innerHTML=autoPanel();
 if(queue)queue.innerHTML=queuePanel();
}
async function runAutopilot(force=false){
 if(!account?.github||!autoEnabled()||autoBusy||cloudBusy||loadError||page!=='dashboard'||document.hidden)return;
 if(!force&&Date.now()-autoLast<600000)return;
 if(pendingFixes().length>=5){autoState='queue-full';refreshAutoUI();return}
 autoBusy=true;autoError='';autoState='scanning';autoLast=Date.now();refreshAutoUI();
 const key=account.account,mode=autoMode();
 try{
  const r=await cloud('autoscan',{mode,aiConsent:mode==='ai'});
  if(account?.account!==key)return;
  autoState=r.status;
  await reloadBoard();
 }catch(e){if(account?.account===key){autoState='error';autoError=e.message;}}
 finally{autoBusy=false;if(account?.account===key)refreshAutoUI()}
}
function startAutopilot(){
 if(autoTimer)return;
 autoTimer=setInterval(()=>runAutopilot(),15000);
 window.addEventListener('focus',()=>runAutopilot());
 document.addEventListener('visibilitychange',()=>runAutopilot());
 runAutopilot();
}
function dashboard(){
 if(!account)return `<section class="panel cloud-start">
  <h2>${tr('Sign in to your workspace','Apne workspace mein login karo')}</h2>
  <p>${tr('Use GitHub for synced bookmarks, free basic fixes, optional AI fixes and approved pull requests. ChatGPT sign-in gives you a separate cloud notebook.','GitHub se bookmarks, free basic fixes, AI fixes aur approved PRs milte hain. ChatGPT login par alag cloud notebook hai.')}</p>
  ${loginActions()}
  <p class="small">${tr('Guest bookmarks stay on this device. Nothing is posted when you sign in.','Guest bookmarks isi device par rahenge. Login karne se kuch post nahi hoga.')}</p>
  <a href="#discover">${tr('Explore as guest','Guest mode mein dekho')}</a></section>`;
 const user=account.github?'@'+esc(account.login):'ChatGPT';
 const connection=account.github?`<h3>${tr('Advanced AI','Advanced AI')}</h3>
  ${account.ai?`<p>OpenRouter · <strong>openrouter/free</strong></p>
  <button data-cloud="disconnect">${tr('Disconnect AI','AI hatao')}</button>`:`<p>${tr('Connect your own OpenRouter account to use free models. Availability and rate limits vary.','Free models ke liye apna OpenRouter account connect karo. Usage limit ho sakti hai.')}</p>
  <a class="btn" target="_top" href="/auth/ai">Connect OpenRouter</a>`}
  <p class="small">${tr('The key stays encrypted for this session. Revoke it at OpenRouter to invalidate it entirely.','Key session mein encrypted hai. Key poori tarah hatane ke liye OpenRouter mein revoke karo.')} ${external('https://openrouter.ai/settings/keys','Manage keys')}</p>
  ${publicAccessPanel()}
  ${account.install?`<h3>GitHub App</h3><div id="repoAccess" aria-live="polite">${repoStatus()}</div>`:''}`:loginActions();
 return `<div class="layout cloud-grid">
  <aside class="panel cloud-card"><h2>${user}</h2>
  <a class="btn" href="#saved">${icon('saved')} ${saved.length} ${tr('saved issues','saved issues')}</a>
  ${connection}
  ${account.github?'<button data-cloud="logout">Sign out of GitHub</button>':'<a class="btn" target="_top" href="/signout-with-chatgpt?return_to=%2F">Sign out</a>'}</aside>
  <div class="cloud-main">
   ${loadError?`<p role="alert">${esc(loadError)}</p>`:''}
   ${account.github?`<section class="panel cloud-card auto-panel" id="autoPanel">${autoPanel()}</section>`:''}
   <section class="panel cloud-card" id="fixQueue">${queuePanel()}</section>
   ${account.github?`<form class="panel cloud-card" id="solveForm"><h2>${tr('Manual issue fix','Manual issue fix')}</h2>
   <p>${tr('Choose an issue in Discover or paste its GitHub link below. The online agent prepares one file for review.','Discover mein issue chuno ya link paste karo. Agent ek file ka change review ke liye banayega.')}</p>
   <div class="fix-modes"><div><strong>${tr('Basic Free','Basic Free')} <span class="chip easy">₹0</span></strong><p>${tr('Simple documentation typos. No API key.','Documentation typo fix. API key nahi chahiye.')}</p></div><div><strong>Advanced AI</strong><p>${account.ai?tr('OpenRouter connected. Free model limits apply.','OpenRouter connected hai.') : tr('Optional • connect OpenRouter for code issues.','Code issues ke liye OpenRouter connect karo.')}</p></div></div>
   <label class="field">GitHub issue URL<input required id="issueUrl" type="url" placeholder="https://github.com/owner/repo/issues/123" maxlength="245"></label>
   <div class="cloud-actions"><button class="primary">${tr('Prepare fix','Fix taiyaar karo')}</button><a class="btn" href="#discover">Discover</a></div></form>`:''}
   <section class="panel cloud-card"><div class="line"><h2>${tr('Recent bookmarks','Saved issues')}</h2><a href="#saved">View all</a></div>
    ${saved.slice(0,4).map(i=>`<button class="cloud-bookmark" data-cloud="saved" data-ticket="${esc(key(i))}">${esc(i.title)}</button>`).join('')||'<p>Use the bookmark icon in Discover to save your first issue.</p>'}</section>
  </div></div>`;
}
async function cloudBookmark(next,i,remove){
 if(cloudBusy||loadError){alert('Wait for sync or refresh your dashboard first.');return false}
 cloudBusy=true;
 try{
  const {repo,number,title,labels,lang,updated,comments,note}=i;
  await cloud('save',{repo,number,title,labels,lang,updated,comments,note:note||'',remove});
  saved=next;if(page==='dashboard')render();else list();
  return true;
 }catch(e){if($('dialog').open)alert(e.message);else toast(e.message);return false}
 finally{cloudBusy=false}
}
let selected,proposal;
function modeDetails(mode){
 return mode==='basic'?tr('Free rules-based correction of a typo or one explicit replacement in Markdown, RST or text documentation. Example: Replace "teh" with "the" in README.md. The original text must match exactly once. No AI provider is contacted.','Free rules se documentation typo ya ek clear text replacement fix karo. Example: Replace "teh" with "the" in README.md. Text ek hi baar hona chahiye. AI service use nahi hogi.') :
 tr('OpenRouter receives the public issue and up to four small public files. Free model availability and limits apply.','Public issue aur chaar tak chhoti files OpenRouter ko jayengi. Free model ki limit ho sakti hai.');
}
function modeConsent(mode){
 return mode==='basic'?tr('Prepare this documentation fix without sending data to an AI provider.','AI ke bina documentation ka fix taiyaar karo.') :
 tr('I agree to send this public issue and relevant files to OpenRouter.','Public issue aur relevant files OpenRouter ko bhejne ki permission deta hoon.');
}
function solveDialog(i){
 if(!account?.github){
  modal(tr('Prepare fix','Fix taiyaar karo'),`<p>${tr('Sign in with GitHub to prepare either kind of fix.','Basic ya Advanced fix ke liye GitHub login karo.')}</p><pre>${esc(url(i))}</pre><button data-cloud="dashboard" class="primary">Dashboard</button>`);
  return;
 }
 selected={repo:i.repo,number:i.number};
 modal(tr('Prepare a fix','Fix taiyaar karo'),`<p>${external(url(i),key(i))}</p>
  <label class="field">${tr('Fix mode','Fix mode')}<select id="fixMode"><option value="basic">Basic Free · No API key</option><option value="ai" ${account.ai?'':'disabled'}>Advanced AI · ${account.ai?'OpenRouter':'Connect OpenRouter first'}</option></select></label>
  <p id="modeDetails">${modeDetails('basic')}</p>
  ${account.ai?'':'<a href="/auth/ai" target="_top">Connect OpenRouter for Advanced AI</a>'}
  <label class="field">${tr('File path (optional)','File ka path (optional)')}<input id="filePath" maxlength="160" placeholder="README.md"></label>
  <label class="confirm"><input type="checkbox" id="sendOK"><span id="modeConsent">${modeConsent('basic')}</span></label>
  <div class="cloud-actions"><button class="primary" data-cloud="generate" disabled>${tr('Generate fix','Fix banao')}</button></div>
  <p class="small">${tr('No code is run or posted during generation.','Is step mein code run ya post nahi hoga.')}</p>`);
}
async function verifyTarget(p){
 const box=$('#targetStatus'),button=$('[data-cloud=submit]');
 if(!box||!button||p!==proposal)return;
 const target=account.login+'/'+p.repo.split('/')[1];
 const fork=p.repo.toLowerCase()!==target.toLowerCase();
 button.disabled=true;
 box.textContent=tr('Checking access…','Access check ho raha hai…');
 const delegated=account.publicPR==='connected';
 if(!delegated)await checkRepoAccess(true);
 if(box!==$('#targetStatus')||p!==proposal)return;
 if(delegated||repoAccess?.repos.some(r=>r.toLowerCase()===target.toLowerCase())){
  box.textContent=fork&&delegated?
   tr('After approval, PatchHarbor will create or reuse your public fork, commit to a new branch and open the PR.','Approve karne par PatchHarbor tumhara public fork banayega ya purana use karega, phir nayi branch par commit karke PR bhejega.'):
   tr('After approval, PatchHarbor will commit to a new branch and open the PR.','Approve karne par PatchHarbor nayi branch par commit karke PR bhejega.');
  button.disabled=false;return;
 }
 box.innerHTML=account.publicPR==='available'?connectPublic():
  '<p>'+tr('This repository is outside your GitHub App access.','Ye repo tumhare GitHub App access mein nahi hai.')+'</p>'+
  (fork?external('https://github.com/'+p.repo+'/fork',tr('Create a fork manually','Khud fork banao'),'btn')+' ':'')+
  external(repoAccess?.manage||account.install,tr('Manage GitHub access','GitHub permission dekho'),'btn');
 button.hidden=true;
}
function previewProposal(p){
 proposal=p;
 const target=account.login+'/'+p.repo.split('/')[1];
 const expired=Date.now()/1000-p.created>=86400;
 const ready=p.stage==='review'&&!expired;
 const body=`<div class="meta">${external(url(p),key(p))} · ${esc(p.stage)} · ${p.mode==='basic'?'Basic Free':'Advanced AI'}</div>
 <p>${esc(p.summary)}</p>
 <h3>${esc(p.path)}</h3>${diffPreview(p.diff)}
 <details><summary>${tr('Full proposed file','Puri file')}</summary><pre>${esc(p.content)}</pre></details>
 <h3>${tr('Public pull request','Public pull request')}</h3>
 <p>${tr('New branch in','Nayi branch')} <b>${esc(target)}</b> · ${esc(p.branch)}</p>
 <p>${tr('Target','Target')} <b>${esc(p.repo)}</b> · ${esc(p.base)} @ ${esc(p.sha.slice(0,10))}</p>
 <pre>${esc(p.title)}\n\n${esc(p.body)}</pre>
 ${expired&&p.stage==='review'?'<p>This proposal expired. Generate a fresh one.</p>':''}
 ${p.result?external(p.result,p.stage==='submitted'?'View pull request':'Inspect on GitHub','btn primary'):''}
 ${ready?`<p class="small">${tr('We recheck the issue, base revision and known contribution restrictions. Tests have not run. This public PR uses your GitHub account. Workflows may run. No auto-merge.','Issue, base aur project ki known restrictions dobara check hongi. Tests nahi chale hain. Public PR tumhare GitHub account se jayega. Workflows chal sakte hain. Auto-merge band hai.')}</p>
 <div id="targetStatus" aria-live="polite"></div>`:''}
 <div class="cloud-actions review-actions">
 ${ready?`<button class="primary" data-cloud="submit" disabled>${tr('Approve & submit PR','Approve karke PR bhejo')}</button>`:''}
 ${['review','blocked'].includes(p.stage)?'<button data-cloud="discard">'+tr('Discard proposal','Fix hatao')+'</button>':''}</div>`;
 modal(tr('Review change','Change check karo'),body);
 if(ready)verifyTarget(p);
}
document.addEventListener('change',e=>{
 if(e.target.id==='autoMode'){
  if(e.target.value==='ai'&&!confirm(tr('Allow automatic scanning to send selected public issues and files to OpenRouter free models? No paid model will be requested.','Auto agent public issues aur files OpenRouter free models ko bhejega. Paid model use nahi hoga. Allow?'))){e.target.value=autoMode();return}
  setPreference('mode',e.target.value);refreshAutoUI();
 }
 if(e.target.id==='fixMode'){const mode=e.target.value;$('#modeDetails').textContent=modeDetails(mode);$('#modeConsent').textContent=modeConsent(mode);$('#sendOK').checked=false;$('[data-cloud=generate]').disabled=true;}
 if(e.target.id==='sendOK')$('[data-cloud=generate]').disabled=!e.target.checked;
});
document.addEventListener('submit',e=>{
 if(e.target.id!=='solveForm')return;
 e.preventDefault();
 const m=$('#issueUrl').value.trim().match(/^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/issues\/([1-9]\d{0,9})\/?(?:[?#].*)?$/i);
 if(!m||!validRepo(m[1]))return toast('Use https://github.com/owner/repo/issues/123');
 solveDialog({repo:m[1],number:Number(m[2])});
});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-cloud]');if(!b||b.disabled)return;
 const action=b.dataset.cloud;
 if(action==='auto-toggle'){
  setPreference('enabled',autoEnabled()?'no':'yes');refreshAutoUI();if(autoEnabled())runAutopilot();return;
 }
 if(action==='auto-now')return runAutopilot(true);
 if(action==='solve')return solveDialog(openItem);
 if(action==='dashboard'){$('dialog').close();location.hash='dashboard';return}
 if(action==='saved')return detail(saved.find(i=>key(i)===b.dataset.ticket));
 if(cloudBusy)return toast('One request is already running.');
 const old=b.textContent,dialogNumber=dialogId;
 b.disabled=true;cloudBusy=true;
 try{
  if(action==='unlink-public'){
   await cloud('disconnect',{provider:'publisher'});account.publicPR='available';render();return;
  }
  if(action==='logout'){await cloud('logout',{});location.replace('/');return}
  if(action==='disconnect'){await cloud('disconnect',{});account.ai=false;setPreference('mode','basic');render();return}
  if(action==='reload'){await Promise.all([reloadBoard(),checkRepoAccess(true)]);loadError='';render();return}
  if(action==='open'){previewProposal(await cloud('fix/'+b.dataset.id));return}
  if(action==='discard'){
   if(!confirm('Discard this saved proposal? This leaves any existing GitHub work unchanged.'))return;
   await cloud('discard',{id:proposal.id});$('dialog').close();await reloadBoard();render();return;
  }
  if(action==='generate'&&$('#sendOK')?.checked){
   b.textContent=tr('Reading files and preparing a patch…','Files se patch ban raha hai…');
   const p=await cloud('generate',{...selected,confirm:true,mode:$('#fixMode').value,path:$('#filePath').value.trim()});
   if(dialogNumber===dialogId&&$('dialog').open)previewProposal(p);else toast('Proposal ready in Dashboard.');
   await reloadBoard();if(page==='dashboard')render();return;
  }
  if(action==='submit'||action==='approve'){
   const approved=action==='approve'?
    pendingFixes().find(f=>f.id===b.dataset.id&&b.closest('#fixQueue')&&document.contains(b)&&!$('dialog').open):
    (b===$('[data-cloud=submit]')&&$('dialog').open?proposal:null);
   if(!approved?.approval||approved.stage!=='review')return;
   b.textContent=tr('Checking and publishing…','Check karke PR bhej rahe hain…');
   const {id,approval,repo}=approved;
   const result=await cloud('submit',{id,approval,confirm:true,publicGrant:account.publicPR==='connected',target:account.login+'/'+repo.split('/')[1]});
   modal('Pull request submitted',external(result.url,'View on GitHub','btn primary'));
   await reloadBoard();if(page==='dashboard')render();
  }
 }catch(err){
  if($('dialog').open){
   const node=document.createElement('p');node.setAttribute('role','alert');node.textContent=err.message;
   $('#content').appendChild(node);node.scrollIntoView({block:'nearest'});
  }else if(action==='approve'){modal(tr('Submission stopped','PR ruk gaya'),'<p role="alert">'+esc(err.message)+'</p>')}else toast(err.message);
  if(action==='submit'||action==='approve'){b.dataset.failed='true';reloadBoard().then(()=>{if(page==='dashboard')render()}).catch(()=>{})}
 }finally{cloudBusy=false;b.disabled=!!b.dataset.failed||(action==='generate'&&!$('#sendOK')?.checked)||action==='submit'||action==='approve';b.textContent=old}
});
