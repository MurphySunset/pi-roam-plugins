"""Import only reviewed plugin paths. Never install or execute upstream code here."""
import json
from pathlib import Path
import re
import shutil
import subprocess as sp
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / 'community.json').read_text())
LOCK = ROOT / 'community.lock.json'
locked = json.loads(LOCK.read_text()) if LOCK.exists() else {}
manifest = ROOT / 'package.json'
package = json.loads(manifest.read_text())
paths = package['chord']['plugins']


def check_path(path):
    if not all(re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9._-]*', part) for part in path.split('/')):
        raise ValueError(path)


def sync(name, source, tmp):
    repo, branch, path = (source[k] for k in ('repo', 'branch', 'path'))
    for value in (name, repo, branch, path):
        check_path(value)
    if '/' in name or repo.count('/') != 1:
        raise ValueError(name)
    url = f'https://github.com/{repo}.git'
    clone = tmp / 'source'
    sp.run(['git', 'clone', '--quiet', '--depth=1', '--single-branch', '--no-tags',
            '--no-checkout', '--branch', branch, url, str(clone)], check=True)

    def git(*args):
        return sp.check_output(['git', *args], cwd=clone)

    target = ROOT / 'community' / name
    stage = tmp / 'plugin'
    stage.mkdir()
    # Read regular blobs only: no symlinks, submodules, filters or hooks.
    for item in git('ls-tree', '-rz', 'HEAD', '--', path, 'LICENSE').split(b'\0'):
        if not item:
            continue
        meta, filename = item.decode().split('\t', 1)
        mode, kind, oid = meta.split()
        if mode not in ('100644', '100755') or kind != 'blob':
            raise ValueError(filename)
        relative = 'LICENSE.upstream' if filename == 'LICENSE' else filename.removeprefix(path + '/')
        check_path(relative)
        out = stage / relative
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open('xb') as f:
            f.write(git('cat-file', 'blob', oid))
        if mode == '100755':
            out.chmod(0o755)
    # Vendor just the explicitly selected runtime modules. Changes to helpers
    # must trigger a PR even when the plugin subtree itself hasn't changed.
    shared = {}
    for module in source.get('shared', []):
        check_path(module)
        oid = git('rev-parse', 'HEAD:shared/' + module).decode().strip()
        out = stage / 'shared' / module
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open('xb') as f:
            f.write(git('cat-file', 'blob', oid))
        shared[module] = oid
    if shared:
        for file in stage.glob('*.ts*'):
            text = file.read_text()
            if '../../shared/' in text:
                file.write_text(text.replace('../../shared/', './shared/'))
    plugin = json.loads((stage / 'plugin.json').read_text())
    if plugin['name'] != name or not (stage / 'LICENSE.upstream').is_file():
        raise ValueError(f'Check plugin ID and license: {name}')
    tree = git('rev-parse', 'HEAD:' + path).decode().strip()
    revision = git('rev-parse', 'HEAD').decode().strip()
    if target.is_symlink() or target.parent.is_symlink():
        raise ValueError(target)
    old = locked.get(name, {})
    if target.exists() and not old:
        raise ValueError(f'Unmanaged directory: {target}')
    if old.get('shared', {}) != shared or old.get('tree') != tree or old.get('source') != source or not target.exists() or \
            (target / 'LICENSE.upstream').read_bytes() != (stage / 'LICENSE.upstream').read_bytes():
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(stage, target)
        locked[name] = dict(source=source, commit=revision, tree=tree, version=plugin['version'])
        if shared:
            locked[name]['shared'] = shared
    entry = 'community/' + name
    if entry not in paths:
        paths.append(entry)
    print(name, locked[name]['version'], locked[name]['commit'])


for name, source in CONFIG.items():
    with tempfile.TemporaryDirectory() as work:
        sync(name, source, Path(work))
for file, data in [(LOCK, locked), (manifest, package)]:
    file.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')
