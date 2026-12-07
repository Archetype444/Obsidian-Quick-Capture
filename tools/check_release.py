"""Validate and scan the text members inside .wox archives before upload."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('privacy_guard', root / '.github/privacy/guard.py')
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
gitdir = Path(subprocess.check_output(['git', 'rev-parse', '--absolute-git-dir'], cwd=root).decode().strip())
scanner = gitdir / 'privacy/bin' / ('gitleaks.exe' if os.name == 'nt' else 'gitleaks')
if not scanner.is_file():
    raise SystemExit('Install the checked secret scanner before packaging.')
allowed = {'index.js', 'plugin.json', 'icon.svg', 'package.json', 'README.md', 'LICENSE', 'SECURITY.md'}
packages = list((root / 'dist').glob('*.wox'))
if not packages:
    raise SystemExit('No release package to check.')
for package in packages:
    with zipfile.ZipFile(package) as archive, tempfile.TemporaryDirectory() as temporary:
        members = archive.infolist()
        if len(members) != len(allowed) or set(archive.namelist()) != allowed:
            raise SystemExit('Unexpected or damaged release archive; publication blocked.')
        for member in members:
            if member.file_size > 64 * 1024 * 1024:
                raise SystemExit('Unexpected release member size; publication blocked.')
        if archive.testzip() is not None:
            raise SystemExit('Release archive integrity check failed; publication blocked.')
        for member in members:
            content = archive.read(member)
            if guard.private_value(content):
                raise SystemExit('Private contact data detected in a release; publication blocked without echoing it.')
            # Member names come from the fixed allowlist; never extract arbitrary paths.
            (Path(temporary) / member.filename).write_bytes(content)
        subprocess.run([str(scanner), 'dir', temporary, '--redact=100', '--no-banner', '--ignore-gitleaks-allow'], check=True)
print('Release content privacy and secret checks passed.')
