'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'../tools/publish_release.cjs'),'utf8');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const original=Buffer.from('original release bytes'),rebuilt=Buffer.from('rebuilt package bytes');
const stable='ObsidianQuickCapture.wox',versioned='ObsidianQuickCapture-v1.0.0.wox';
async function run({existing=true,stableMismatch=false,badDownload=false}={}){
 const requests=[],uploads=[],logs=[];
 const versionedAsset={name:versioned,size:original.length,digest:'sha256:'+hash(original),browser_download_url:'https://github.com/Archetype444/Obsidian-Quick-Capture/releases/download/v1.0.0/'+versioned};
 const release={html_url:'https://github.com/Archetype444/Obsidian-Quick-Capture/releases/tag/v1.0.0',upload_url:'https://uploads.github.com/repos/Archetype444/Obsidian-Quick-Capture/releases/1/assets{?name,label}',assets:existing?[versionedAsset,{name:'SHA256SUMS.txt'}]:[]};
 if(stableMismatch)release.assets.push({name:stable,digest:'sha256:'+hash(rebuilt)});
 const process={env:{GITHUB_REPOSITORY:'Archetype444/Obsidian-Quick-Capture',GITHUB_TOKEN:'test-workflow-token',GITHUB_SHA:'a'.repeat(40)}};
 const fetch=async(url,options={})=>{
  url=String(url);requests.push({url,options});
  if(url===versionedAsset.browser_download_url){assert.equal(options.headers,undefined,'public download must not receive credentials');const bytes=badDownload?rebuilt:original;return {ok:true,arrayBuffer:async()=>bytes};}
  if(url.includes('/releases/tags/'))return {status:existing?200:404,ok:existing,json:async()=>release};
  if(url.includes('uploads.github.com')){uploads.push({name:new URL(url).searchParams.get('name'),data:Buffer.from(options.body)});return {ok:true,json:async()=>({})};}
  if(url.endsWith('/releases')&&options.method==='POST')return {ok:true,json:async()=>release};
  throw Error('Unexpected request '+url);
 };
 const sandbox={Buffer,URL,process,fetch,__dirname:path.join(__dirname,'../tools'),console:{log:s=>logs.push(s),error:s=>logs.push(s)},require:name=>name==='node:fs'?{readFileSync:p=>path.basename(p)==='plugin.json'?'{"Version":"1.0.0","Name":"Obsidian Quick Capture"}':rebuilt}:require(name)};
 await vm.runInNewContext(source,sandbox);return {process,uploads,requests,logs};
}
test('stable alias uses the original released bytes and leaves existing assets alone',async()=>{const r=await run();assert.equal(r.process.exitCode,undefined);assert.deepEqual(r.uploads.map(a=>a.name),[stable,stable+'.sha256']);assert.deepEqual(r.uploads[0].data,original);assert.match(r.uploads[1].data.toString(),new RegExp(hash(original)));});
test('a changed public download fails verification before any upload',async()=>{const r=await run({badDownload:true});assert.equal(r.process.exitCode,1);assert.equal(r.uploads.length,0);assert.ok(r.logs.some(s=>s.includes('failed verification')));});
test('an existing stable alias with different bytes is never overwritten',async()=>{const r=await run({stableMismatch:true});assert.equal(r.process.exitCode,1);assert.equal(r.uploads.length,0);});
test('new releases contain stable and versioned packages with matching checksums',async()=>{const r=await run({existing:false});assert.equal(r.process.exitCode,undefined);assert.deepEqual(r.uploads.map(a=>a.name),[versioned,stable,'SHA256SUMS.txt',stable+'.sha256']);for(const a of r.uploads.slice(0,2))assert.deepEqual(a.data,rebuilt);assert.match(r.uploads[2].data.toString(),new RegExp(hash(rebuilt)));});
