'use strict';
// Runs only in the repository's release workflow after validation succeeds.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),meta=JSON.parse(fs.readFileSync(path.join(root,'src/plugin.json'),'utf8'));
const repository=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN,sha=process.env.GITHUB_SHA;
if(repository!=='Archetype444/Obsidian-Quick-Capture'||!token||!/^[a-f0-9]{40}$/.test(sha||''))throw Error('Expected repository workflow context is required.');
const base='https://api.github.com/repos/'+repository,headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
async function request(url,options={}){const response=await fetch(url,{...options,headers:{...headers,...options.headers}});if(!response.ok)throw Error('GitHub release request failed: '+response.status);return response.json();}
async function main(){
 const tag='v'+meta.Version,found=await fetch(base+'/releases/tags/'+tag,{headers});let release;
 if(found.status===404)release=await request(base+'/releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tag_name:tag,target_commitish:sha,name:meta.Name+' '+meta.Version,draft:false,prerelease:false,body:'Capture logs, text, Markdown tasks and note search from Wox. TaskNotes is an optional integration. Free under the MIT licence.\n\nRequires Windows, Wox 2.4.2+ and Node.js 20+. Set your vault folder after installation. Disable overlapping keywords on older capture plugins.\n\nThe source tests run on Windows and Linux, and the extracted .wox is tested before release. Live Wox UI verification remains a manual check. See README.md and SECURITY.md for setup, privacy and limitations.\n\nThe SHA256SUMS.txt asset verifies the package download.'})});
 else{if(!found.ok)throw Error('Cannot check release: '+found.status);release=await found.json();}
 const upload=release.upload_url.replace(/\{.*$/,'');if(new URL(upload).hostname!=='uploads.github.com')throw Error('Unexpected release host.');
 for(const name of ['ObsidianQuickCapture-v'+meta.Version+'.wox','SHA256SUMS.txt']){
  if(release.assets?.some(a=>a.name===name)){console.log('Kept existing asset '+name);continue;}
  await request(upload+'?name='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:fs.readFileSync(path.join(root,'dist',name))});
 }
 console.log(release.html_url);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
