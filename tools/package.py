"""Deterministic, allowlisted Wox package; never walk the developer's directories."""
import hashlib,json,zipfile,re
from pathlib import Path
root=Path(__file__).resolve().parents[1]
meta=json.loads((root/'src/plugin.json').read_text(encoding='utf-8'))
if meta['Id'] != 'f4200bd2-291c-4214-a125-a1a6c26c5805':
 raise ValueError('Unexpected plugin identity.')
if meta['Entry'] != 'index.js' or meta['Runtime'] != 'NODEJS':
 raise ValueError('Unexpected plugin entry or runtime.')
if not re.fullmatch(r'\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?',meta['Version']):
 raise ValueError('Invalid package version.')
files={p:(root/'src'/p).read_bytes() for p in ['index.js','plugin.json','icon.svg']}
files.update({p:(root/p).read_bytes() for p in ['README.md','LICENSE','SECURITY.md']})
files['package.json']=(json.dumps({'name':'wox-plugin-obsidian-quick-capture','version':meta['Version'],'private':True,'type':'commonjs','main':'index.js','engines':{'node':'>=22'}},indent=2)+'\n').encode()
out=root/'dist';out.mkdir(exist_ok=True)
package=out/('ObsidianQuickCapture-v'+meta['Version']+'.wox')
with zipfile.ZipFile(package,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
 for name,data in sorted(files.items()):
  info=zipfile.ZipInfo(name,(2026,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
  z.writestr(info,data)
with zipfile.ZipFile(package) as z:
 if z.testzip() is not None or set(z.namelist()) != set(files):
  raise ValueError('Package integrity check failed.')
 for name,data in files.items():
  if z.read(name) != data:raise ValueError('Package content check failed.')
sha=hashlib.sha256(package.read_bytes()).hexdigest()
stable=out/'ObsidianQuickCapture.wox'
stable.write_bytes(package.read_bytes())
(out/'SHA256SUMS.txt').write_text(sha+'  '+package.name+'\n'+sha+'  '+stable.name+'\n',encoding='utf-8',newline='\n')
(out/(stable.name+'.sha256')).write_text(sha+'  '+stable.name+'\n',encoding='utf-8',newline='\n')
print(package)
print(sha)
