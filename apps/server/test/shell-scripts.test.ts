import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// install.sh runs on its own (curl … | bash), before there is a checkout, so it can't load code
// from the repository: the download bar and the steps are one block that both scripts carry.
const root = path.resolve(import.meta.dirname, '../../..')
const scripts = ['install.sh', 'coltex'].map(name => ({ name, text: fs.readFileSync(path.join(root, name), 'utf8') }))

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start)
  const to = text.indexOf(end, from)
  assert.ok(from >= 0 && to > from, `${start} … ${end}`)
  return text.slice(from, to)
}

/** Each language's message keys, from the msg_<lang> functions. */
function messageKeys(text: string) {
  const block = between(text, '# >>> messages', '# <<< messages')
  const keys = new Map<string, Set<string>>()
  for (const m of block.matchAll(/^msg_(\w+)\(\) \{\n([\s\S]*?)^\}/gm)) {
    keys.set(m[1]!, new Set([...m[2]!.matchAll(/^ {4}([a-z0-9_]+)\) M=/gm)].map(k => k[1]!)))
  }
  return keys
}

describe('install.sh and coltex', () => {
  test('parse with bash', () => {
    for (const { name } of scripts) execFileSync('bash', ['-n', path.join(root, name)])
    for (const file of ['services/deployment.sh', 'services/upgrade.sh', 'services/repair.sh', 'services/valkey-repair.sh',
      'apps/server/benchmarks/validation/run-repair.sh', 'apps/server/benchmarks/validation/run-repair-power-cut.sh',
      'apps/server/benchmarks/validation/run-install-upgrade.sh', 'apps/server/benchmarks/validation/run-power-cut.sh']) {
      execFileSync('bash', ['-n', path.join(root, file)])
    }
  })

  test('carry the same shared block', () => {
    const [install, coltex] = scripts.map(s => between(s.text, '# >>> shared', '# <<< shared'))
    assert.equal(coltex, install)
  })

  test('have every message in all 14 languages', () => {
    for (const { name, text } of scripts) {
      const keys = messageKeys(text)
      assert.equal(keys.size, 14, name)
      const english = keys.get('en')!
      for (const [lang, set] of keys) {
        assert.deepEqual([...english].filter(k => !set.has(k)), [], `${name}: missing in ${lang}`)
        assert.deepEqual([...set].filter(k => !english.has(k)), [], `${name}: only in ${lang}`)
      }
    }
  })

  test('the shared block finds its messages in both', () => {
    const shared = between(scripts[0]!.text, '# >>> shared', '# <<< shared')
    const used = new Set([...shared.matchAll(/\$\(T ([a-z0-9_]+)/g)].map(m => m[1]!))
    for (const { name, text } of scripts) {
      const english = messageKeys(text).get('en')!
      for (const key of used) assert.ok(english.has(key), `${name}: ${key}`)
    }
  })

  test('all deployment checks have messages and help entries', () => {
    const cli = scripts[1]!.text
    const helper = ['deployment', 'upgrade', 'repair'].map(name =>
      fs.readFileSync(path.join(root, 'services', name + '.sh'), 'utf8')).join('\n')
    const keys = messageKeys(cli).get('en')!
    for (const match of helper.matchAll(/(?:^|\s)T ([a-z_]+)/gm)) assert.ok(keys.has(match[1]!), match[1])
    assert.equal(cli.match(/^    coltex repair /gm)?.length, 28)
    for (const match of helper.matchAll(/(?:^|\s)repair_confirm ([a-z_]+)/gm)) assert.ok(keys.has(match[1]!), match[1])
    assert.equal(cli.match(/^    coltex check +/gm)?.length, 14)
    assert.equal(cli.match(/^    coltex recover +/gm)?.length, 14)
  })

  test('recovery stops before changes on a different cluster, database or guard', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coltex-recover-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const image = 'sha256:' + 'a'.repeat(64)
    const state = `installing 1234567890abcdef 10 20 30 ${image} ${image} ${image}\n`
    fs.writeFileSync(path.join(dir, 'state'), state)
    for (const [cluster, oid, guard, old] of [
      [11, 30, '1234567890abcdef', 20], [10, 31, '1234567890abcdef', 20],
      [10, 30, 'wrong', 20], [10, 30, '', 20], [10, 30, '1234567890abcdef', 21],
    ]) {
      const result = spawnSync('bash', ['-euc', `
        source services/upgrade.sh
        upgrade_dir="$1"
        docker() {
          case "$*" in
            "compose ps -aq postgres") echo db ;;
            "inspect -f {{.State.Running}} db") echo true ;;
            *) echo unexpected; exit 2 ;;
          esac
        }
        upgrade_sql() { if [ "$1" = 'SELECT system_identifier FROM pg_control_system()' ]; then echo ${cluster}; else echo unexpected; exit 2; fi; }
        database_id() { if [ "$1" = coltex ]; then echo ${oid}; else echo ${old}; fi; }
        database_guard() { echo '${guard}'; }
        T() { :; }
        protected_upgrade recover
      `, 'test', dir], { cwd: root, encoding: 'utf8' })
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.stdout, '')
      assert.equal(fs.readFileSync(path.join(dir, 'state'), 'utf8'), state)
    }
  })

  test('the TeX Live check drains dependency images even with pipefail enabled', () => {
    const check = between(scripts[1]!.text, 'texlive_note() {', '# The user id owning')
    const result = spawnSync('bash', ['-ec', `
      set -o pipefail
      get() { echo standard; }
      docker() {
        case "$1" in
          compose) awk 'BEGIN {print "compiler"; for (i=0; i<30000; i++) print "dependency"}' ;;
          image) echo "$4" ;;
        esac
      }
      T() { echo "$1"; }
      note() { echo "$1"; }
      ${check}
      texlive_note
    `], { env: { ...process.env, DIR: root }, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), 'texlive_update')
  })

  test('settings survive a failed replacement, preserve literal values and stay private', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coltex-settings-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    execFileSync('git', ['init', '-q', dir])
    const shared = between(scripts[1]!.text, '# >>> shared', '# <<< shared')
    const file = path.join(dir, '.env')
    fs.writeFileSync(file, '# comment\nA=old')
    const run = (body: string) => spawnSync('bash', ['-ec', shared + '\n' + body], { cwd: dir })
    assert.notEqual(run('mv() { return 1; }; setting A interrupted').status, 0)
    assert.equal(fs.readFileSync(file, 'utf8'), '# comment\nA=old')
    assert.equal(run("setting B ''; setting A 'x&y|z'").status, 0)
    assert.equal(fs.readFileSync(file, 'utf8'), '# comment\nA=x&y|z\nB=\n')
    assert.equal(fs.statSync(file).mode & 0o777, 0o600)
    assert.ok(!fs.readdirSync(path.join(dir, '.git')).some(f => f.startsWith('coltex-env.')))
  })

  test('a deployment lock survives exec, rejects another writer and expires with its owner', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coltex-lock-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    execFileSync('git', ['init', '-q', dir])
    const shared = between(scripts[1]!.text, '# >>> shared', '# <<< shared')
    const run = (body: string) => spawnSync('bash', ['-ec', shared + '\n' + body],
      { env: { ...process.env, DIR: dir }, encoding: 'utf8' })
    const owner = run(`
      deployment_lock
      deployment_lock
      if (unset COLTEX_LOCK_FILE; deployment_lock); then exit 7; fi
      exec bash -ec 'test -e /dev/fd/9'
    `)
    assert.equal(owner.status, 0, owner.stderr)
    assert.equal(run('deployment_lock').status, 0)
  })

  test('failed readiness checks name the unavailable component', () => {
    for (const [code, service] of [[1, 'server'], [21, 'PostgreSQL'], [22, 'Valkey'], [23, 'compiler']] as const) {
      const result = spawnSync('bash', ['-ec', `
        source services/deployment.sh
        docker() { return ${code}; }
        T() { echo "$@"; }
        wait_for_deployment 0
      `], { cwd: root, encoding: 'utf8' })
      assert.equal(result.status, 1)
      assert.equal(result.stderr.trim(), 'service_error service=' + service)
      assert.equal(result.stdout, '')
    }
  })

  test('AOF diagnosis requires evidence from this boot even with stale Docker logs', () => {
    for (const mode of ['stale', 'recent', 'short']) {
      const result = spawnSync('bash', ['-ec', `
        source services/deployment.sh
        T() { echo "$1"; }
        docker() {
          case "$1" in
            compose) echo container ;;
            inspect) echo 2026-01-01T01:00:00.000000000Z ;;
            logs)
              echo "2026-01-01T00:59:00.000000000Z Bad file format reading the append only file"
              if [ "$MODE" = recent ] || { [ "$MODE" = short ] && [ "$4" = 20 ]; }; then
                echo "2026-01-01T01:00:01.000000000Z Bad file format reading the append only file"
              fi ;;
          esac
        }
        valkey_diagnosis
      `], { cwd: root, encoding: 'utf8', env: { ...process.env, MODE: mode } })
      assert.equal(result.status, mode === 'stale' ? 1 : 0)
      assert.equal(result.stderr.trim(), mode === 'stale' ? '' : 'repair_aof')
    }
  })

  test('check never writes credentials or starts services when inputs are missing', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coltex-check-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    fs.mkdirSync(path.join(dir, 'services'))
    for (const file of ['coltex', 'services/deployment.sh', 'services/upgrade.sh']) fs.copyFileSync(path.join(root, file), path.join(dir, file))
    fs.writeFileSync(path.join(dir, 'docker'), `#!/bin/sh
case "$1 $2" in
  'compose --project-directory') echo COMPOSE_PROJECT_NAME=coltex; cat .env ;;
  'ps -aq'|'volume ls') ;;
  *) touch unexpected; exit 1 ;;
esac
`, { mode: 0o700 })
    for (const input of ['', 'POSTGRES_PASSWORD=sensitive']) {
      fs.writeFileSync(path.join(dir, '.env'), input)
      const result = spawnSync('bash', ['coltex', 'check'], {
        cwd: dir, encoding: 'utf8', env: { PATH: dir + ':' + process.env.PATH, HOME: dir },
      })
      assert.equal(result.status, 1)
      assert.match(result.stderr, input ? /VALKEY_PASSWORD/ : /POSTGRES_PASSWORD/)
      assert.doesNotMatch(result.stdout + result.stderr, /sensitive/)
      assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), input)
      assert.equal(fs.existsSync(path.join(dir, 'unexpected')), false)
    }
  })
})

test('opening recovery only resumes with one complete, valid target record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coltex-opening-'))
  const image = 'sha256:' + 'a'.repeat(64)
  const record = [image, image, image].join(' ')
  try {
    fs.writeFileSync(path.join(dir, 'state'), `opening 1234567890abcdef 10 20 30 ${record}\n`)
    fs.writeFileSync(path.join(dir, 'target.next'), record + '\n')
    for (const value of [undefined, '', record.slice(0, -5) + '\n', record, record + '\nextra\n', 'bad ' + record + '\n', record + '\n']) {
      if (value !== undefined) fs.writeFileSync(path.join(dir, 'target'), value)
      const result = spawnSync('bash', ['-euc', `
        DIR=$PWD
        source services/upgrade.sh
        upgrade_dir="$1"
        T() { :; }
        upgrade_connect() { :; }
        database_id() { echo 30; }
        database_guard() { echo 1234567890abcdef; }
        upgrade_identity() { echo '${image}'; }
        wait_for_deployment() { echo checked; }
        upgrade_sql() { echo released; }
        upgrade_finish() { echo finished; }
        protected_upgrade recover
      `, 'test', dir], { cwd: root, encoding: 'utf8' })
      if (value === record + '\n') {
        assert.equal(result.status, 0, result.stderr)
        assert.equal(result.stdout, 'checked\nreleased\nfinished\n')
      } else {
        assert.notEqual(result.status, 0, String(value))
        assert.equal(result.stdout, '')
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('repair resumes a locked drain and refuses publication after an unclean stop', () => {
  for (const code of [0, 137]) {
    const result = spawnSync('bash', ['-ec', `
      source services/repair.sh
      server=server compiler=compiler
      T() { echo "$1"; }
      repair_running() { return 0; }
      repair_save() { echo "saved $1"; }
      upgrade_control() { echo "control $1"; }
      docker() {
        if [ "$1" = inspect ]; then echo "$EXIT_STATUS"; fi
        return 0
      }
      repair_offline
    `], { cwd: root, encoding: 'utf8', env: { ...process.env, EXIT_STATUS: String(code) } })
    assert.equal(result.status, code ? 1 : 0)
    assert.equal(result.stdout.trim(), code ? 'control refreeze' : 'control refreeze\nsaved publish')
    if (code) assert.match(result.stderr, /repair_manual/)
  }
})

test('recreating a missing deployment uses the saved release', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'previous.env'), 'COLTEX_IMAGE_TAG=v0.0.6\n')
  fs.writeFileSync(path.join(dir, 'pending'), 'v0.0.7\n')
  const out = execFileSync('bash', ['-ec', `
    source services/upgrade.sh
    upgrade_dir="$DIR"
    get() { echo v0.0.7; }
    deployment_inputs() { project=isolated; }
    wait_for_deployment() { :; }
    git() {
      case "$1" in
        rev-parse) echo "$DIR/pending" ;;
        show) echo "$2" ;;
        cat-file) return 1 ;;
      esac
    }
    docker() {
      case "$1 $2" in
        "volume inspect") echo isolated ;;
        "compose --project-directory") echo "$COLTEX_IMAGE_TAG"; cat "$COMPOSE_FILE" ;;
      esac
    }
    upgrade_start_previous
  `], { cwd: root, encoding: 'utf8', env: { ...process.env, DIR: dir } })
  assert.equal(out.trim(), 'v0.0.6\nv0.0.6:docker-compose.yml')
})

test('hourly reporting preserves the driver failure and fails independently', t => {
  const stage = fs.readFileSync(path.join(root, 'apps/server/benchmarks/validation/dual/stage.sh'), 'utf8')
  const block = between(stage.slice(stage.indexOf('    worker=$!')), '    worker=$!', ' ;;')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hourly-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'samples.jsonl'), '{}\n')
  for (const [driver, hourly] of [[0, 0], [1, 0], [0, 2], [3, 2]] as const) {
    const res = spawnSync('bash', ['-ec', `
      set -o pipefail
      compose=(echo)
      seconds=1
      node() { cat >/dev/null; return "${hourly}"; }
      (exit ${driver}) &
      ${block}
    `], { env: { ...process.env, dir }, encoding: 'utf8' })
    assert.equal(res.status, driver || hourly, res.stderr)
  }
})
