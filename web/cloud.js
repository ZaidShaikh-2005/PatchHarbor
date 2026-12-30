'use strict';
// The public explorer can still run as a static client without the Worker.
let account=null,configured=false,serverLive=false,fixes=[],loadError='',cloudBusy=false;
async function cloud(path,payload){
 const r=await fetch('/api/'+path,{method:payload?'POST':'GET',cache:'no-store',credentials:'same-origin',
  headers:payload?{'Content-Type':'application/json','X-PatchHarbor':'1'}:{},
  body:payload?JSON.stringify({...payload,account:account?.account}):undefined,signal:AbortSignal.timeout(path==='generate'?110000:path==='submit'?60000:12000)});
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
 ${serverLive&&!account?'<a class="btn" target="_top" href="/signin-with-chatgpt?return_to=%2F%23dashboard">Sign in with ChatGPT</a>':''}</div>`;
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
 });
 return accessPromise;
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
  ${account.install?`<h3>GitHub App</h3><div id="repoAccess" aria-live="polite">${repoStatus()}</div>`:''}`:loginActions();
 return `<div class="layout cloud-grid">
  <aside class="panel cloud-card"><h2>${user}</h2>
  <a class="btn" href="#saved">${icon('saved')} ${saved.length} ${tr('saved issues','saved issues')}</a>
  ${connection}
  ${account.github?'<button data-cloud="logout">Sign out of GitHub</button>':'<a class="btn" target="_top" href="/signout-with-chatgpt?return_to=%2F">Sign out</a>'}</aside>
  <div class="cloud-main">
   ${loadError?`<p role="alert">${esc(loadError)}</p>`:''}
   ${account.github?`<form class="panel cloud-card" id="solveForm"><h2>${tr('Fix a public issue','Public issue solve karo')}</h2>
   <p>${tr('Choose an issue in Discover or paste its GitHub link below. The online agent prepares one file for review.','Discover mein issue chuno ya link paste karo. Agent ek file ka change review ke liye banayega.')}</p>
   <div class="fix-modes"><div><strong>${tr('Basic Free','Basic Free')} <span class="chip easy">₹0</span></strong><p>${tr('Simple documentation typos. No API key.','Documentation typo fix. API key nahi chahiye.')}</p></div><div><strong>Advanced AI</strong><p>${account.ai?tr('OpenRouter connected. Free model limits apply.','OpenRouter connected hai.') : tr('Optional • connect OpenRouter for code issues.','Code issues ke liye OpenRouter connect karo.')}</p></div></div>
   <label class="field">GitHub issue URL<input required id="issueUrl" type="url" placeholder="https://github.com/owner/repo/issues/123" maxlength="245"></label>
   <div class="cloud-actions"><button class="primary">${tr('Prepare fix','Fix taiyaar karo')}</button><a class="btn" href="#discover">Discover</a></div></form>`:''}
   <section class="panel cloud-card"><div class="line"><h2>${tr('Fixes and pull requests','Fixes aur PRs')}</h2><button data-cloud="reload">Refresh</button></div>
   ${fixes.length?fixes.map(f=>`<div class="cloud-job"><div><p>${esc(f.ticket)} · ${stamp(f.created*1000)}</p><h3>${esc(f.title)}</h3><span class="chip easy">${esc(f.stage)}</span> <span class="chip">${f.mode==='basic'?'Basic Free':'Advanced AI'}</span></div>
    <button data-cloud="open" data-id="${esc(f.id)}">${f.stage==='review'?'Review':'Details'}</button></div>`).join(''):`<p>${tr('Your suggested changes and submitted pull requests will appear here.','Tumhare suggested fixes aur PRs yahan dikhenge.')}</p>`}
   </section>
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
 return mode==='basic'?tr('I checked the project rules and want to prepare this documentation fix.','Maine project rules check kiye hain. Basic fix taiyaar karo.') :
 tr('I checked the project rules and agree to send this public context for AI processing.','Maine project rules check kiye hain aur public context AI ko bhejne ki permission deta hoon.');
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
async function verifyTarget(p,force=false){
 const box=$('#targetStatus');
 if(!box||p!==proposal)return;
 const checkbox=$('#reviewOK'),button=$('[data-cloud=submit]');
 checkbox.disabled=true;checkbox.checked=false;button.disabled=true;
 box.textContent=tr('Checking PR permissions…','PR permissions check ho rahi hain…');
 await checkRepoAccess(force);
 if(box!==$('#targetStatus')||p!==proposal)return;
 const target=account.login+'/'+p.repo.split('/')[1];
 const allowed=repoAccess?.repos.includes(target);
 if(allowed){
  box.innerHTML='<strong class="connected">PR access verified · '+esc(target)+'</strong>';
  checkbox.disabled=false;return;
 }
 const indeterminate=['partial','error'].includes(repoAccess?.status);
 checkbox.disabled=!indeterminate;
 const message=indeterminate?tr('Access could not be confirmed here. It will be checked before creating a branch.','Access confirm nahi hua. Branch banane se pehle dobara check hoga.'):
  tr('Select this public repository on GitHub to enable submission.','PR bhejne ke liye GitHub par ye public repo select karo.');
 box.innerHTML='<p>'+message+'</p><div class="row">'+
  external(repoAccess?.manage||account.install,target,'btn')+'<button data-cloud="recheck">'+tr('Check again','Dobara check karo')+'</button></div>';
}
function previewProposal(p){
 proposal=p;
 const target=account.login+'/'+p.repo.split('/')[1];
 const expired=Date.now()/1000-p.created>=86400;
 const ready=p.stage==='review'&&!expired;
 const body=`<div class="meta">${external(url(p),key(p))} · ${esc(p.stage)} · ${p.mode==='basic'?'Basic Free':'Advanced AI'}</div>
 <p>${esc(p.summary)}</p>
 <h3>${esc(p.path)}</h3><pre class="change">${p.diff.split('\n').map(line=>`<span class="${line.startsWith('+')?'plus':line.startsWith('-')?'minus':''}">${esc(line)}</span>`).join('\n')}</pre>
 <details><summary>${tr('Full proposed file','Puri file')}</summary><pre>${esc(p.content)}</pre></details>
 <h3>${tr('Public pull request','Public pull request')}</h3>
 <p>${tr('New branch in','Nayi branch')} <b>${esc(target)}</b> · ${esc(p.branch)}</p>
 <p>${tr('Target','Target')} <b>${esc(p.repo)}</b> · ${esc(p.base)} @ ${esc(p.sha.slice(0,10))}</p>
 <pre>${esc(p.title)}\n\n${esc(p.body)}</pre>
 ${expired&&p.stage==='review'?'<p>This proposal expired. Generate a fresh one.</p>':''}
 ${p.result?external(p.result,p.stage==='submitted'?'View pull request':'Inspect on GitHub','btn primary'):''}
 ${ready?`<p>${tr('The patch has not been executed or tested. Approval creates a public branch, commit and pull request as you. Repository workflows may run. No auto-merge.','Patch test nahi hua. Approval par tumhare naam se public branch, commit aur PR banega. Repo workflows chal sakte hain. Auto-merge band hai.')}</p>
 ${p.repo!==target?`<p>${external('https://github.com/'+p.repo+'/fork','Create your fork first')} · ${tr('Keep the original name.','Original naam rakho.')}</p>`:''}
 <div id="targetStatus" aria-live="polite"></div>
 <label class="confirm"><input id="reviewOK" type="checkbox" disabled>${tr('I reviewed this diff, checked the project rules and approve this exact public pull request.','Maine diff aur project rules check kiye hain. Main isi public PR ko approve karta hoon.')}</label>
 <button class="primary" data-cloud="submit" disabled>${tr('Approve & submit PR','Approve karke PR bhejo')}</button>`:''}
 ${['review','blocked'].includes(p.stage)?'<button data-cloud="discard">Discard proposal</button>':''}`;
 modal(tr('Review change','Change check karo'),body);
 if(ready)verifyTarget(p);
}
document.addEventListener('change',e=>{
 if(e.target.id==='fixMode'){const mode=e.target.value;$('#modeDetails').textContent=modeDetails(mode);$('#modeConsent').textContent=modeConsent(mode);$('#sendOK').checked=false;$('[data-cloud=generate]').disabled=true;}
 if(e.target.id==='sendOK')$('[data-cloud=generate]').disabled=!e.target.checked;
 if(e.target.id==='reviewOK')$('[data-cloud=submit]').disabled=!e.target.checked;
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
 if(action==='solve')return solveDialog(openItem);
 if(action==='recheck')return verifyTarget(proposal,true);
 if(action==='dashboard'){$('dialog').close();location.hash='dashboard';return}
 if(action==='saved')return detail(saved.find(i=>key(i)===b.dataset.ticket));
 if(cloudBusy)return toast('One request is already running.');
 const old=b.textContent,dialogNumber=dialogId;
 b.disabled=true;cloudBusy=true;
 try{
  if(action==='logout'){await cloud('logout',{});location.replace('/');return}
  if(action==='disconnect'){await cloud('disconnect',{});account.ai=false;render();return}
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
  if(action==='submit'&&$('#reviewOK')?.checked){
   b.textContent='Submitting…';
   const {id,approval,repo}=proposal;
   const result=await cloud('submit',{id,approval,confirm:true,target:account.login+'/'+repo.split('/')[1]});
   modal('Pull request submitted',external(result.url,'View on GitHub','btn primary'));
   await reloadBoard();if(page==='dashboard')render();
  }
 }catch(err){
  if($('dialog').open){
   const node=document.createElement('p');node.setAttribute('role','alert');node.textContent=err.message;
   $('#content').appendChild(node);node.scrollIntoView({block:'nearest'});
  }else toast(err.message);
  if(action==='submit'){b.dataset.failed='true';reloadBoard().then(()=>{if(page==='dashboard')render()}).catch(()=>{})}
 }finally{cloudBusy=false;b.disabled=!!b.dataset.failed||(action==='generate'&&!$('#sendOK')?.checked)||(action==='submit'&&!$('#reviewOK')?.checked);b.textContent=old}
});
