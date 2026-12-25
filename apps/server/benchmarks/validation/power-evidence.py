"""Record an isolated power suite without changing its recovery behavior."""
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import sys

SUITES = {
    'review': ('run-review-power-cut.sh', 'all', 'draft sync-rollback durable published file database partial ack-accept ack-reject ack-undo replay'),
    'cleanup': ('run-power-cut.sh', 'cleanup', 'before clone swapped guarded restore cleanup'),
    'opening': ('run-power-cut.sh', 'opening', 'opening'),
}
SERVICES = {'server': 'coltex-power-test:server', 'compiler': 'coltex-power-test:compiler',
            'postgres': 'postgres:18-alpine', 'valkey': 'valkey/valkey:9-alpine'}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def guest(*args):
    return subprocess.check_output(['limactl', 'shell', '--workdir', '/', 'ctpower', 'sudo', '-H', *args], text=True).strip()


def run(suite, out):
    script, mode, points = SUITES[suite]
    expected = points.split()
    require(os.environ.get('VAL_POWER_CUT') == 'ctpower' and os.environ.get('LIMA_HOME'), 'Expected disposable Lima home')
    require(guest('hostname') == 'lima-ctpower', 'Unexpected guest')
    tags = SERVICES.copy()
    if suite != 'review':
        tags['old'] = 'ct-rc-local:old'
    ids = {}
    for name, tag in tags.items():
        value = os.environ['VAL_POWER_' + name.upper() + '_ID']
        require(re.fullmatch('sha256:[0-9a-f]{64}', value), 'Missing build-host ID for ' + name)
        require(guest('docker', 'image', 'inspect', '-f', '{{.Id}}', tag) == value, 'Image mismatch for ' + name)
        ids[name] = value
    base = Path(__file__).resolve().parent
    os.chdir(base.parents[3])
    require(not subprocess.check_output(['git', 'status', '--porcelain']), 'Use a clean checkout')
    cmd = ['bash', str((base / script).relative_to(Path.cwd())), mode]
    out.mkdir(mode=0o700)
    meta = {'argv': cmd, 'images': ids, 'revision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
            'sha256': hashlib.sha256((base / script).read_bytes()).hexdigest(), 'points': expected}
    (out / 'manifest.json').write_text(json.dumps(meta, indent=2))
    root = '/root/review-test' if suite == 'review' else '/root/power-test'
    seen = []
    with (out / 'raw.log').open('xb', buffering=0) as log, (out / 'boots.jsonl').open('x') as boots:
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as child:
            try:
                for line in child.stdout:
                    log.write(line)
                    sys.stdout.buffer.write(line)
                    match = re.match(rb'PASS (?:review )?power loss ([a-z-]+) boot=([0-9a-f-]+)', line)
                    if not match:
                        continue
                    point, boot = [x.decode() for x in match.groups()]
                    require(expected[len(seen)] == point and boot not in seen, 'Unexpected point or reused boot')
                    # Bind each PASS to its running containers on that very boot.
                    images = guest('bash', '-ec', """
                      cd "$1"
                      test "$(cat /proc/sys/kernel/random/boot_id)" = "$2"
                      for service in server compiler postgres valkey; do
                        docker inspect -f '{{.Image}}' "$(docker compose ps -q "$service")"
                      done
                      test "$(cat /proc/sys/kernel/random/boot_id)" = "$2"
                    """, 'evidence', root, boot).splitlines()
                    actual = dict(zip(SERVICES, images))
                    boots.write(json.dumps({'point': point, 'boot': boot, 'images': actual}) + '\n')
                    boots.flush()
                    running = {key: ids[key] for key in SERVICES}
                    if suite != 'review' and point not in ('cleanup', 'opening'):
                        running['server'] = ids['old']
                    require(len(images) == 4 and actual == running, 'Unexpected running image')
                    seen.append(boot)
            except BaseException:
                child.terminate()
                raise
            require(child.wait() == 0 and len(seen) == len(expected), 'Incomplete suite')
    (out / 'passed').write_text(hashlib.sha256((out / 'raw.log').read_bytes()).hexdigest() + '\n')


if __name__ == '__main__':
    os.umask(0o077)
    run(sys.argv[1], Path(sys.argv[2]).resolve())
