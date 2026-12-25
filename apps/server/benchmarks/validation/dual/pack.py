"""Build a self-contained, offline-plannable dual-host validation driver."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

source = Path(__file__).resolve().parent
root = source.parents[4]
validation = source.parent.relative_to(root)
output = Path(sys.argv[1]).resolve()
os.chdir(root)
os.umask(0o077)
revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
if not re.fullmatch('[a-f0-9]{40}', revision):
    raise ValueError('Missing candidate commit')
# Keep development bundles explicitly distinct from release evidence.
dirty = subprocess.check_output(['git', 'status', '--porcelain'])
if dirty and '--development' not in sys.argv[2:]:
    raise ValueError('Package the final driver from a clean checkout')
tag = revision[:7] if not dirty else 'development'
output.mkdir()
(output / validation).mkdir(parents=True)
(output / 'revision').write_text(tag if dirty else revision)
for name in ['matrix.mjs', 'batch.sh', 'stage.sh', 'verify.mjs', 'hourly.mjs', 'expected.json']:
    (output / name).write_text((source / name).read_text().replace('CANDIDATE_ID', tag).replace('CANDIDATE_REVISION', revision if not dirty else tag))
for name in ['compose-validation.yml', 'compose-cgroup-parent.yml', 'compose-review-gate.yml', 'review-gate.mjs', 'fake-webdav.ts']:
    shutil.copyfile(validation / name, output / validation / name)
shutil.copyfile(validation / 'soak-evidence.ts', output / 'soak-evidence.ts')
esbuild = next((root / 'node_modules/.pnpm').glob('esbuild@*/node_modules/esbuild/bin/esbuild'))
banner = ("import {createRequire as ctrcRequire} from 'node:module';import {fileURLToPath as ctrcPath} from 'node:url';"
          "const require=ctrcRequire(import.meta.url), __filename=ctrcPath(import.meta.url),__dirname=ctrcPath(new URL('.',import.meta.url));")
for name, original in [('capacity-cloud', 'run-low-config'), ('reliability-cloud', 'run-data-reliability'),
                       ('soak-cloud', 'run-soak'), ('soak-reader', 'soak-reader'), ('run-security', 'run-security')]:
    code = (validation / (original + '.ts')).read_text()
    if name != original:
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / (name + '.ts')
            target.write_text(code)
            patch = source / (name + '.diff')
            subprocess.run(['patch', '-f', '-F', '0', str(target)], input=patch.read_text(), text=True, check=True)
            code = target.read_text()
            shutil.copyfile(patch, output / patch.name)
    dest = output / validation / (name + '.mjs')
    subprocess.run([esbuild, '--loader=ts', '--bundle', '--format=esm', '--platform=node', '--target=node26',
                    '--external:pg-native', '--banner:js=' + banner, '--outfile=' + str(dest)],
                   cwd=validation, input=code, text=True, check=True)
    subprocess.run(['node', '--check', dest], check=True)
for file in output.glob('*.sh'):
    subprocess.run(['bash', '-n', file], check=True)
for file in output.glob('*.mjs'):
    subprocess.run(['node', '--check', file], check=True)
for role in ['small', 'large']:
    plan = subprocess.check_output(['bash', output / 'batch.sh', role, 'all', '--plan'])
    (output / (role + '.plan')).write_bytes(plan)
