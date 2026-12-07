'use strict';
// Release-only utility; never loaded by the plugin runtime.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),meta=JSON.parse(fs.readFileSync(path.join(root,'src/plugin.json'),'utf8'));
const repository=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN,sha=process.env.GITHUB_SHA;
if(repository!=='Archetype444/Obsidian-Quick-Capture'||!token||!/^[a-f0-9]{40}$/.test(sha||'')||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(meta.Version))throw Error('Expected repository workflow context is required.');
const base='https://api.github.com/repos/'+repository,headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
async function request(url,options={}){const response=await fetch(url,{...options,headers:{...headers,...options.headers}});if(!response.ok)throw Error('GitHub release request failed: '+response.status);return response.json();}
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function main(){
 const tag='v'+meta.Version,found=await fetch(base+'/releases/tags/'+tag,{headers});let release;
 if(found.status===404)release=await request(base+'/releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tag_name:tag,target_commitish:sha,name:meta.Name+' '+meta.Version,draft:false,prerelease:false,body:'Capture logs, text, Markdown tasks and note search from Wox. TaskNotes is optional. Free under the MIT licence. Requires Windows, Wox 2.4.2+ and Node.js 22+. Set your vault folder after installation. Tests run on Windows and Linux and against the extracted package. See README.md and SECURITY.md for setup and limitations. ObsidianQuickCapture.wox is the stable store download; checksum assets verify downloads.'})});
 else{if(!found.ok)throw Error('Cannot check release: '+found.status);release=await found.json();}
 const upload=release.upload_url.replace(/\{.*$/,'');if(new URL(upload).hostname!=='uploads.github.com')throw Error('Unexpected release host.');
 const versioned='ObsidianQuickCapture-v'+meta.Version+'.wox',stable='ObsidianQuickCapture.wox';
 const existing=release.assets?.find(a=>a.name===versioned);let bytes;
 if(existing){
  // Backfill aliases from the ORIGINAL release bytes, never a rebuilt package.
  const url=new URL(existing.browser_download_url);
  if(url.hostname!=='github.com'||!url.pathname.startsWith('/'+repository+'/releases/download/')||!/^sha256:[a-f0-9]{64}$/.test(existing.digest||'')||existing.size>50*1024*1024)throw Error('Cannot verify the existing release asset.');
  const response=await fetch(url.href); // Public URL; no credential headers.
  if(!response.ok)throw Error('Cannot read existing release asset: '+response.status);
  bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length!==existing.size||'sha256:'+digest(bytes)!==existing.digest)throw Error('Existing release asset failed verification.');
 }else bytes=fs.readFileSync(path.join(root,'dist',versioned));
 const checksum=digest(bytes);
 const assets=new Map([[versioned,bytes],[stable,bytes],['SHA256SUMS.txt',Buffer.from(checksum+'  '+versioned+'\n'+checksum+'  '+stable+'\n')],[stable+'.sha256',Buffer.from(checksum+'  '+stable+'\n')]]);
 for(const [name,data]of assets){
  const old=release.assets?.find(a=>a.name===name);
  if(old){
   if(name===stable&&old.digest!=='sha256:'+checksum)throw Error('Stable asset already exists with different bytes; it was left unchanged.');
   console.log('Kept existing asset '+name);continue;
  }
  await request(upload+'?name='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:data});
 }
 console.log(release.html_url);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
