#!/usr/bin/env python3
"""Install a checksum-pinned secret scanner in Git's private directory."""
import hashlib
import io
from pathlib import Path
import platform
import tarfile
import urllib.request
import zipfile

VERSION = '8.30.1'
ARCHIVES = {
    ('linux', 'x64'): ('tar.gz', '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb'),
    ('linux', 'arm64'): ('tar.gz', 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080'),
    ('darwin', 'x64'): ('tar.gz', 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709'),
    ('darwin', 'arm64'): ('tar.gz', 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5'),
    ('windows', 'x64'): ('zip', 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e'),
    ('windows', 'arm64'): ('zip', 'b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f'),
}


def install():
    """Verify the archive before reading just its fixed executable member."""
    system = platform.system().lower()
    machine = platform.machine().lower()
    arch = 'arm64' if machine in ('arm64', 'aarch64') else 'x64' if machine in ('x86_64', 'amd64') else None
    if (system, arch) not in ARCHIVES:
        raise SystemExit('Secret scanning is unsupported on this platform; publication remains blocked.')
    extension, expected = ARCHIVES[(system, arch)]
    folder = Path(__file__).resolve().parent / 'bin'
    folder.mkdir(exist_ok=True)
    target = folder / ('gitleaks.exe' if system == 'windows' else 'gitleaks')
    receipt = folder / 'scanner.sha256'
    if target.is_file() and receipt.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == receipt.read_text().strip():
        return
    name = f'gitleaks_{VERSION}_{system}_{arch}.{extension}'
    url = f'https://github.com/gitleaks/gitleaks/releases/download/v{VERSION}/{name}'
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read(64 * 1024 * 1024)
    if hashlib.sha256(data).hexdigest() != expected:
        raise SystemExit('Secret scanner archive checksum mismatch; publication remains blocked.')
    if extension == 'zip':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            executable = archive.read('gitleaks.exe')
    else:
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
            member = archive.getmember('gitleaks')
            if not member.isfile():
                raise SystemExit('Unexpected secret scanner archive member.')
            executable = archive.extractfile(member).read()
    temporary = target.with_suffix('.download')
    temporary.write_bytes(executable)
    temporary.chmod(0o700)
    temporary.replace(target)
    receipt.write_text(hashlib.sha256(executable).hexdigest() + '\n')
    print('Installed checksum-verified Gitleaks ' + VERSION + ' in the private Git directory.')


if __name__ == '__main__':
    install()
