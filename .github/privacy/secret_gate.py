#!/usr/bin/env python3
"""Fail closed on identity, history or secret findings before commits and pushes."""
import os
from pathlib import Path
import subprocess
import sys


def main():
    """Combine the existing privacy guard with full-history and staged secret scans."""
    folder = Path(__file__).resolve().parent
    mode = sys.argv[1] if len(sys.argv) == 2 else 'all'
    if mode not in ('all', 'staged', 'push'):
        raise SystemExit('Unknown publication gate mode.')
    scanner = folder / 'bin' / ('gitleaks.exe' if os.name == 'nt' else 'gitleaks')
    if not scanner.is_file():
        raise SystemExit('Secret scanner is missing. Run .github/privacy/setup.py before publishing.')
    if Path('.gitleaks.toml').exists() or Path('.gitleaksignore').exists():
        raise SystemExit('Custom secret-scan exclusions require an explicit policy review; publication remains blocked.')
    env = dict(os.environ)
    env.pop('GITLEAKS_CONFIG', None)
    env.pop('GITLEAKS_CONFIG_TOML', None)
    subprocess.run([sys.executable, str(folder / 'guard.py'), 'all'], check=True, env=env)
    if mode == 'push':
        subprocess.run([sys.executable, str(folder / 'guard.py'), 'push'], input=sys.stdin.buffer.read(), check=True, env=env)
    else:
        subprocess.run([sys.executable, str(folder / 'guard.py'), 'staged'], check=True, env=env)
    common = [str(scanner), 'git', '--redact=100', '--no-banner', '--log-level', 'warn', '--ignore-gitleaks-allow']
    count = subprocess.check_output(['git', 'rev-list', '--all', '--count'], env=env).strip()
    if count != b'0':
        subprocess.run(common + ['--log-opts=--all', '.'], check=True, env=env)
    if mode in ('staged', 'all'):
        subprocess.run(common + ['--pre-commit', '--staged', '.'], check=True, env=env)
    print('Local privacy and secret gates passed.')


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError:
        raise SystemExit('Publication blocked by a privacy or secret check. Findings remain redacted.')
