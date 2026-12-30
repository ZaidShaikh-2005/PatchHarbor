// Build the static client and API into one Worker module without secrets.
import { readFileSync as read, writeFileSync as write, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const out=resolve(root,'dist'),temp=mkdtempSync(resolve(tmpdir(),'ph-site-'));
const assets={};
try {
 execFileSync(process.env.PYTHON||'python3',[resolve(root,'scripts/build-web.py'),temp]);
 for (const name of ['index.html','explorer.js','explorer.css','sample.json','mark.svg','world.js','world.css','fonts/pressstart2p.ttf','fonts/rajdhani.ttf','fonts/pressstart2p-OFL.txt','fonts/rajdhani-OFL.txt','cloud.js','cloud.css']){
  const type={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',svg:'image/svg+xml',ttf:'font/ttf',json:'application/json',txt:'text/plain'}[name.split('.').at(-1)];
  const file=read(resolve(temp,name));
  assets['/'+name]=[type,file.toString('base64')];
 }
} finally {rmSync(temp,{recursive:true,force:true})}
mkdirSync(resolve(out,'server'),{recursive:true});
const source=read(resolve(root,'cloud/worker.mjs'),'utf8');
write(resolve(out,'server/index.js'),source.replace('const assets = {};','const assets = '+JSON.stringify(assets)+';'));
if(existsSync(resolve(root,'.openai/hosting.json'))){
 mkdirSync(resolve(out,'.openai'),{recursive:true});
 cpSync(resolve(root,'.openai/hosting.json'),resolve(out,'.openai/hosting.json'));
}
cpSync(resolve(root,'drizzle'),resolve(out,'drizzle'),{recursive:true});
