// A same-origin gateway for the public PatchHarbor client. No provider credentials here.
const worker='https://patchharbor-zaid.fancythistle128.chatgpt.site';
const safety={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const deny=(status,error)=>Response.json({error},{status,headers:safety});
const readRoute=/^(?:api\/(?:me|dashboard|access|fix\/[\w-]{43})|auth\/(?:github|authorized|publish|published|ai|model))$/;
const writeRoute=/^api\/(?:logout|save|unlink-public|disconnect|discard|generate|autoscan|submit)$/;
export default {
 async fetch(request){
  try{
   const url=new URL(request.url);
   const route=url.searchParams.get('ph')||url.pathname.slice(1);
   const method=request.method;
   if(!(method==='GET'&&readRoute.test(route)||method==='POST'&&writeRoute.test(route)))return deny(404,'Unknown route.');
   const target=new URL('/'+route,worker);
   const headers=new Headers();
   const auth=route.startsWith('auth/');
   if(auth){
    // The Worker picks the one registered production domain. No client-provided return URL.
    headers.set('X-PatchHarbor-Frontend','vercel');
    for(const key of ['code','state'])if(url.searchParams.has(key))target.searchParams.set(key,url.searchParams.get(key));
   }
   const cookies=(request.headers.get('cookie')||'').split(/;\s*/).filter(s=>/^__Host-ph-(session|flow)=[\w+/=-]{1,2048}$/.test(s));
   if(cookies.length)headers.set('Cookie',cookies.join('; '));
   let body;
   if(method==='POST'){
    const source=request.headers.get('origin');
    const host=request.headers.get('host')||url.host;
    if(!source||source!=='https://'+host||request.headers.get('x-patchharbor')!=='1'||
     request.headers.get('content-type')?.split(';')[0]!=='application/json')return deny(403,'Reload PatchHarbor and retry.');
    body=await request.arrayBuffer();
    if(body.byteLength>30000)return deny(413,'Request too large.');
    headers.set('Content-Type','application/json');
    headers.set('Origin',worker);
    headers.set('X-PatchHarbor','1');
   }
   const upstream=await fetch(target,{method,headers,body,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(150000)});
   const output=new Headers(safety);
   const location=upstream.headers.get('location');
   if(location){
    const next=new URL(location,worker);
    if(!auth||!([worker,'https://github.com','https://openrouter.ai'].includes(next.origin)))return deny(502,'Unexpected sign-in response.');
    output.set('Location',next.origin===worker?'/#dashboard':next.href);
   }else{
    const contentType=upstream.headers.get('content-type')||'';
    if(!contentType.includes('application/json')&&!(auth&&contentType.startsWith('text/html')))return deny(502,'Dashboard service unavailable.');
    output.set('Content-Type',contentType);
    if(auth)output.set('Content-Security-Policy',"default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
   }
   for(const cookie of upstream.headers.getSetCookie()){
    if(/^__Host-ph-(session|flow)=/.test(cookie)&&/; HttpOnly/i.test(cookie)&&/; Secure/i.test(cookie))output.append('Set-Cookie',cookie);
   }
   return new Response(location?null:upstream.body,{status:upstream.status,headers:output});
  }catch{return deny(502,'PatchHarbor could not reach its dashboard service.')}
 }
};
