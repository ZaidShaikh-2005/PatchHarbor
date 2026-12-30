/* Shared portfolio HUD. The scenery uses a fixed pixel grid in each palette. */
(() => {
  const load = (key, fallback) => {try {return localStorage.getItem('ph:'+key)||fallback} catch {return fallback}};
  const store = (key, value) => {try {localStorage.setItem('ph:'+key,value)} catch {}};
  const themes = {'dark':'Dark','light':'Light','arcade-dark':'Arcade Dark','arcade-light':'Arcade Light'};
  const t = load('theme','dark');
  const anchor = '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" class="anchor"><path fill-rule="evenodd" d="M13 1h6v2h2v6h-2v2h-1v3h6v3h-6v9h3v-2h3v-3h-2v-2h8v8h-2v-2h-2v2h-3v2h-5v2h-4v-2H9v-2H6v-2H4v2H2v-8h8v2H8v3h3v2h3v-9H8v-3h6v-3h-1V9h-2V3h2zm1 3v4h4V4z"/></svg>';
  const brand = anchor+'<b>Patch<span>Harbor</span></b>';
  const palette = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M22 12a10 10 0 1 0-10 10c4 0-1-6 4-6h2a4 4 0 0 0 4-4Z"/><path stroke-linecap="round" stroke-width="3" d="M7 12h0m2-5h0m5 0h0m3 4h0"/></svg>';
  function paint(canvas) {
    if (!canvas.clientWidth) return;
    const ctx=canvas.getContext('2d'), h=96, w=Math.round(h*canvas.clientWidth/canvas.clientHeight);
    canvas.width=w; canvas.height=h;
    const theme=document.body.dataset.theme, day=theme.endsWith('light'), arcade=theme.startsWith('arcade');
    const colors=day?['#8db9ef','#bedaff','#ffdea8','#99afe0','#6d92c8','#4975aa','#315581','#1f3e65','#689fd2','#b4e5f5','#fff0a5']:
      arcade?['#031219','#094050','#ff8381','#275563','#133647','#0c2b3d','#081c28','#040e16','#103347','#27c3c4','#fed792']:
      ['#101633','#343d7b','#ffaca1','#6a63a3','#454982','#292f61','#191d40','#0e1029','#242e64','#858af6','#ffdc8c'];
    let seed=23;
    const rand=()=> (seed=seed*16807%2147483647)/2147483647;
    function rect(x,y,a,b,c){ctx.fillStyle=c;ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(a),Math.ceil(b))}
    function grad(y1,y2,stops){
      const g=ctx.createLinearGradient(0,y1,0,y2);
      stops.forEach((s,i)=>g.addColorStop(i/(stops.length-1),s));return g;
    }
    const [sky,mid,haze,far,hill,rock,coast,ink,sea,foam,sun]=colors;
    rect(0,0,w,69,grad(0,69,[sky,mid,haze]));
    const lx=w-Math.min(68,Math.round(w*.18)), mx=lx-Math.min(94,Math.round(w*.28));
    function disc(x,y,r,c){
      for(let i=-r;i<=r;i++){const m=Math.round(Math.sqrt(r*r-i*i));rect(x-m,y+i,2*m+1,1,c)}
    }
    if(!day)for(let i=0;i<w*.21;i++){
      const x=rand()*w,y=rand()*46;
      rect(x,y,1,1,rand()>.65?'#fff9da':'#c3ccff94');
      if(i%18===0){rect(x-1,y,3,1,'#d3dcff');rect(x,y-1,1,3,'#d3dcff')}
    }
    for(let r=34;r>10;r-=4)disc(mx,29,r,'#ffcf8007');
    disc(mx,29,10,day?'#ffdf89':'#fff1c6');
    for(let i=0;i<20;i++){
      const x=lx-230+rand()*300, y=27+rand()*30;
      for(let j=0;j<4;j++)rect(x+rand()*18,y+j*2,rand()*28+4,1+rand(),day?'#ffffff55':'#ffc0bc44');
    }
    // Mountain ridges and the two halves of the bay
    for(let layer=0;layer<3;layer++){
      let drift=0;
      for(let x=0;x<w;x++){
        drift=Math.max(-4,Math.min(4,drift*.93+rand()*2-1));
        const d=lx-x;
        const valley=Math.max(0,1-Math.abs(d-90)/76);
        const y=45+9*layer+drift+5*Math.sin(d/14+2*layer)+3*Math.sin(d/7-layer)+valley*12;
        if(y<69)rect(x,Math.floor(y),1,69-Math.floor(y),[far,hill,rock][layer]);
      }
    }
    rect(0,69,w,27,grad(69,96,[foam,sea,ink]));
    for(let j=0;j<w*.94;j++){
      const x=rand()*w,y=69+rand()*27;
      rect(x,y,rand()*9+1,1,rand()>.3?coast+'77':foam+'88');
    }
    for(let i=0;i<62;i++){
      const y=rand()*27;
      rect(mx+(rand()-.5)*(y+9)-3,y+69,rand()*11+1,1,i%3?sun+'aa':'#fff4da');
    }
    const pine=(x,y,n)=>{
      rect(x,y-n,1,n,ink);
      for(let j=0;j<n-2;j++){const r=Math.floor(j*.22)*(j%5===0?.55:1);rect(x-r,y-n+j,r*2+1,1,coast)}
    };
    for(let i=0;i<30;i++)pine(lx+21+rand()*64,66,7+rand()*31);
    for(let x=-48;x<w-lx;x++){
      const y=Math.floor(63+Math.max(0,-x-14)*.53+Math.sin(x/4)*1.6+rand()*2);
      rect(lx+x,y,1,Math.max(0,80-y+Math.sin(x/6)*4),ink);
      if(y<76)rect(lx+x,y,1,rand()*7+1,rock);
      if(x%6===0)rect(lx+x,y,5,1,hill);
    }
    for(let i=0;i<38;i++)rect(lx-46+rand()*108,78+rand()*18,rand()*12,1,ink);
    // Lantern room, tapered stone tower, cottage, gallery railings
    const block=(x,y,a,b,c)=>rect(lx+x,y,a,b,c);
    for(let i=0;i<34;i++){
      const r=5+Math.floor(i/9), stripe=i>9&&i<18;
      block(-r-1,31+i,2*r+3,1,ink);
      block(-r,31+i,r,1,stripe?'#fa735b':'#fff1d5');
      block(0,31+i,r+1,1,stripe?'#a1324a':'#9598ca');
      block(r-2,31+i,3,1,stripe?'#72294b':'#6568a0');
    }
    for(const y of [35,45,54])block(-3,y,2,4,ink);
    block(-10,29,21,3,ink);block(-10,26,21,1,ink);
    for(let i=-10;i<=10;i+=2)block(i,26,1,4,ink);
    block(-6,19,13,10,ink);block(-5,20,11,7,sun);
    block(-1,20,3,7,'#ffffeb');
    for(let i=0;i<5;i++)block(-8+i*2,18-i,17-i*4,1,ink);
    block(-1,10,2,6,ink);block(-1,9,2,2,sun);
    for(let d=0;d<118;d++){
      const r=Math.floor(1+d*.12);
      block(-4-d,23-r,1,2*r+1,'rgba(255,228,143,'+(.65*(1-d/118))+')');
    }
    for(let r=14;r>2;r-=2)disc(lx,23,r,'#ffdb7412');
    block(9,55,18,10,'#e5bda9');block(19,55,8,10,'#777cb8');
    for(let j=0;j<6;j++)block(7+j,55-j,22-j*2,1,j?'#bd4e55':ink);
    block(11,58,3,7,ink);block(16,58,2,3,sun);block(21,58,3,3,sun);
    block(22,47,2,6,ink);
    // Small sailboat, birds and foreground headland
    const bx=mx-46;
    rect(bx,58,1,18,ink);
    for(let j=0;j<13;j++){const r=Math.floor(j*.64);if(r)rect(bx-r,60+j,r,1,'#ffe1c4');if(r>1)rect(bx+2,60+j,r-1,1,'#c2b6e1')}
    for(let j=0;j<4;j++)rect(bx-11+j,74+j,23-2*j,1,ink);
    for(let i=0;i<10;i++)rect(bx-8+rand()*14,78+rand()*10,rand()*7,1,coast);
    for(const [dx,y] of [[-34,28],[-42,22],[-29,19],[23,38]]){
      rect(mx+dx,y,2,1,ink);rect(mx+dx+2,y+1,1,1,ink);rect(mx+dx+3,y,2,1,ink);
    }
    for(let i=0;i<26;i++){
      const x=bx-63-rand()*117;rect(x,73,20,23,ink);pine(x,80,12+(bx-x-60)*.29*rand());
    }
  }
  function init(){
    const root=document.body;
    function theme(name){
      root.dataset.theme=name;
      document.querySelectorAll('canvas.harbor').forEach(paint);
      store('theme',name);
    }
    root.dataset.theme=Object.hasOwn(themes,t)?t:'dark';
    document.querySelectorAll('.brand').forEach(el=>el.innerHTML=brand);
    document.querySelectorAll('.palette').forEach(el=>{
      el.innerHTML=palette+'<select aria-label="Color theme" title="Color theme">'+Object.entries(themes).map(([value,name])=>'<option value="'+value+'">'+name+'</option>').join('')+'</select>';
      el.lastChild.value=root.dataset.theme;
      el.lastChild.onchange=e=>{theme(e.target.value);document.querySelectorAll('.palette select').forEach(s=>s.value=e.target.value)};
    });
    const resizer=new ResizeObserver(entries=>entries.forEach(entry=>paint(entry.target)));
    window.harborWorld.observe=el=>resizer.observe(el);
    document.querySelectorAll('canvas.harbor').forEach(el=>resizer.observe(el));
  }
  window.harborWorld={load,store,init};
  init();
})();
