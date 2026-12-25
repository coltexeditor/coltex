import fs from 'node:fs'
import { healthySoakCounters, journalHealthy, verifyServerHours } from './soak-evidence.ts'
import assert from 'node:assert/strict'
const [dir,stage,kind,seconds,release,profile,mode] = process.argv.slice(2)
assert(process.argv.length===8 || (process.argv.length===9 && mode==='--running'))
const read=name=>fs.readFileSync(dir+'/'+name,'utf8').trim()
const revision='CANDIDATE_REVISION'
assert.match(revision,/^[0-9a-f]{40}$/)
assert.equal(fs.readFileSync(new URL('./revision',import.meta.url),'utf8').trim(),revision)
assert.equal(read('revision'),revision)
const boot=read('boot')
assert.match(boot,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
assert.equal(read('boot-end'),boot)
if (!mode) {
  assert.equal(read('exit-code'),'0')
  assert(Date.parse(read('end'))>=Date.parse(read('start')))
}
const r=JSON.parse(fs.readFileSync(dir+'/result.json','utf8'))
assert.equal(r.ok,true)
import {stagePlan,checkHost} from './matrix.mjs'
const spec=stagePlan(process.env.CT_ROLE,stage)
assert.deepEqual([stage,kind,+seconds,+release],[profile,spec.kind,spec.seconds,spec.release])
assert.equal(read('plan'),[spec.role,stage,spec.mode,spec.cpu,spec.gib,spec.slots,seconds,release,spec.ip].join(' '))
const shared=spec.mode==='shared'
const brief={revision,boot,role:spec.role,target:spec.ip,stage,kind,seconds:+seconds,release:+release,shared,ok:true}
const host=fs.readFileSync(dir+'/host.log','utf8').trim().split('\n')
const stamps=host.map(line=>Date.parse(line.split(' ')[0]))
assert(stamps.every((ts,i)=>Number.isFinite(ts) && (!i || (ts>stamps[i-1] && ts-stamps[i-1]<40000))), 'host gap')
assert(host.every(line=>/ runFreeKiB:\d+$/.test(line)), 'truncated host record')
if (+seconds) assert(stamps.at(-1)-stamps[0] >= (+seconds + (+release) - 35)*1000, 'short host sampling window')
const oom=host.map(s=>Number(s.match(/oom_kill:(\d+)/)?.[1]))
assert(oom.length && oom.every(v=>Number.isFinite(v) && v===oom[0]), 'host OOM or missing host sample')
const services=['server','compiler','postgres','valkey']
const ids=services.map(service=>process.env['CT_'+service.toUpperCase()+'_ID'])
assert(ids.every(id=>/^sha256:[0-9a-f]{64}$/.test(id)))
assert.deepEqual(read('images.pinned').split('\n'),ids)
const running=services.map((service,i)=>service+' '+ids[i]+' running 0')
assert.deepEqual(fs.readFileSync(dir+'/runtime-images','utf8').trim().split('\n'),kind==='fixture'?[...running,...running]:running)
assert.equal(fs.readFileSync(dir+'/queue-state','utf8').trim(),ids[3]+' 0 running')
assert.deepEqual(fs.readFileSync(dir+'/persistence','utf8').trim().split('\n'),['appendfsync','always'])
brief.images=Object.fromEntries(services.map((service,i)=>[service,ids[i]]))
brief.appendfsync='always'
if(kind==='fixture'){
  const expected=JSON.parse(fs.readFileSync(new URL('./expected.json',import.meta.url),'utf8'))[stage]
  assert.deepEqual(r.checks.map(c=>c.name).sort(),expected)
  assert(r.checks.every(c=>c.ok===true))
  brief.checks=r.checks.map(c=>c.name)
} else {
  assert.equal(r.runtime.role,spec.role)
  assert.equal(r.runtime.serverId,process.env.CT_SERVER_ID)
  assert.equal(r.runtime.compilerId,process.env.CT_COMPILER_ID)
  assert.equal(r.runtime.postgresId,process.env.CT_POSTGRES_ID)
  assert.equal(r.runtime.valkeyId,process.env.CT_VALKEY_ID)
  assert.equal(Boolean(r.runtime.parent),shared)
  brief.runtime=r.runtime
}
if(kind==='capacity'){
  const p=r.profiles[profile]
  assert.deepEqual([r.runtime.cpus,r.runtime.gib,r.runtime.slots],[spec.cpu,spec.gib,spec.slots])
  if (shared) {
    assert.equal(p.guest,null)
    assert.equal(Number(p.resources.sharedCgroupMemoryMax),spec.gib*2**30)
    assert.equal(p.sharedCpuMax,spec.cpu*100000+' 100000')
  } else checkHost(spec.role,p.guest.cpus,p.guest.memoryTotal/1024)
  assert(p.ok && p.mixed.durationMs>=Number(seconds)*1000 && p.mixed.converged)
  assert.equal(p.waves.length,5)
  assert(p.waves.every(w=>w.allSuccessAndVerified && w.individualMs.length===10))
  assert.equal(p.resources.oomKill,0)
  assert.equal(p.resources.sampleErrors,0)
  const warm=p.waves.slice(1)
  const times=warm.flatMap(w=>w.individualMs).sort((a,b)=>a-b)
  const walls=warm.map(w=>w.wallMs).sort((a,b)=>a-b)
  const m=p.mixed
  Object.assign(brief,{matrix:Object.keys(p.compileMatrix),coldWallMs:p.waves[0].wallMs,
    warmMedianWallMs:(walls[1]+walls[2])/2,warmRequestP95Ms:times[Math.ceil(times.length*.95)-1],
    warmProjectsPerSecond:40000/walls.reduce((s,n)=>s+n,0),guest:p.guest,resources:p.resources,
    mixed:{durationMs:m.durationMs,ws:m.wsLatencyMs,saves:m.savesMs,compiles:m.compileDuringLoad.successesVerified,
      httpErrors:m.httpErrors,saveTimeouts:m.saveTimeouts,converged:m.converged}})
} else if(kind==='soak'){
  const evidence=JSON.parse(fs.readFileSync(dir+'/server-hours.json','utf8'))
  verifyServerHours(evidence, Date.parse(r.startedAt), +seconds, r.http.routes)
  brief.serverHours=evidence
  const c=r.counters
  assert.equal(r.segments.length,1)
  assert.equal(r.distinctUsers,20)
  assert.equal(r.activeCount,20)
  assert.equal(r.scope,'linux-host')
  checkHost(spec.role,r.initialHost.cores,r.initialHost.memoryTotal/1024)
  assert.deepEqual([r.runtime.cpus,r.runtime.gib,r.runtime.slots],[spec.cpu,spec.gib,spec.slots])
  assert(r.actualDurationMs>=seconds*1000 && r.releaseMs>=release*1000)
  assert(r.complete && !r.interrupted && !r.timeouts.length)
  assert(r.finalSample.receipts.probes===r.finalSample.receipts.verified && r.finalSample.receipts.failures===0)
  assert(r.convergence.a && r.convergence.b)
  for(const key of ['savesInterrupted','savesTimedOut','savesReadErrors','httpErrors','http5xx','receiptFailures','receiptMismatches','snapshotErrors','backupErrors','compileFailures'])assert.equal(c[key],0,key)
  assert(c.receiptVerified>=Math.max(4,4*Math.floor(seconds/32)) && c.receiptVerified===c.receiptProbes && c.savesExpected===r.latency.autosave.n)
  assert(c.wsDelivered===c.wsTokens && c.wsDelivered>0 && c.compilesVerified===c.compiles && c.snapshots>0)
  assert(c.reviewsAccepted>0 && c.reviewsRejected>0 && c.suggestionsAdded===c.reviewsAccepted+c.reviewsRejected)
  assert.equal(Object.values(r.http.routes).reduce((n,v)=>n+v.total,0),c.httpRequests)
  assert.equal(r.fakeWebdavFilesKept,Math.min(3,c.backups+r.scheduledBackups))
  if(+seconds<=600) assert.equal(c.backups,1)
  if(+seconds===28800) {
    assert.equal(r.scheduledBackups,1)
    assert.equal(r.fakeWebdavFilesKept,3)
    assert(c.writerSwitches>0 && c.backups>0 && c.snapshots>0)
    assert.deepEqual(r.halfHours.reviewA.filter(b=>b.n>0 && b.startMinute<480).map(b=>b.startMinute),Array.from({length:16},(_,i)=>30*i))
  }
  const samples=fs.readFileSync(dir+'/samples.jsonl','utf8').trim().split('\n').map(line=>JSON.parse(line))
  const live=samples.filter(s=>['start','soak'].includes(s.phase))
  assert.equal(samples.length,r.sampleCount)
  assert(samples.every(s=>[s.journal?.files,s.journal?.reviewFiles,s.journal?.oldestMs].every(n=>Number.isSafeInteger(n)&&n>=0)&&s.journal.reviewFiles<=s.journal.files),'missing journal evidence')
  assert(journalHealthy(samples),'stale journal, persistent queue or undrained saves')
  const timings=samples.map(s=>s.containers?.process?.soak)
  assert(timings.every(healthySoakCounters), 'save failures or retry')
  assert(timings.some(t=>t.reviewSingleCount>0)&&timings.some(t=>t.reviewLockWaitCount>0),'missing review timings')
  for(const key of ['reviewRssMax','reviewHeapMax','reviewLockHeldMaxMs']) {
    const values=timings.flatMap(t=>key in t?[t[key]]:[])
    assert(values.length && values.every(v=>Number.isFinite(v)&&v>0),'missing '+key)
    brief[key]=Math.max(...values)
  }
  brief.journal={maxPending:Math.max(...samples.map(s=>s.journal.files)),maxReview:Math.max(...samples.map(s=>s.journal.reviewFiles)),oldestMs:Math.max(...samples.map(s=>s.journal.oldestMs)),final:0}
  assert(samples.every(s=>s.host.cores===spec.cpu && s.host.oomKills===r.initialHost.oomKills && s.cgroup===null))
  assert.equal(samples[0].phase,'start')
  assert(live.every((s,i)=>!i || (s.at>live[i-1].at && s.at-live[i-1].at<37500)))
  assert(live.length>=Math.floor(seconds/15) && samples.at(-1).phase==='release')
  assert(live.at(-1).elapsedMs>=(+seconds-20)*1000)
  const tail=samples.filter(s=>s.phase==='release')
  assert(samples[live.length]?.phase==='load-stopped' && tail.length + live.length + 1 === samples.length)
  assert(tail.at(-1).at-samples[live.length].at >= release*1000-1000)
  assert(live.every(s=>s.containers.process.soak && s.routes.reviewA && s.generator && s.postgres.stateBytes && s.observerDocs && s.unchangedServices))
  assert(live.every(s=>s.workerStats.length===2 && s.receipts && s.timeouts.length===0))
  assert(r.finalSample.routes.editedHistoryList.n>0)
  const review=r.finalSample.routes.reviewA
  if(+seconds===28800) assert(review.n>0 && Number.isFinite(review.p95) && review.p95<300)
  const interval=(from,to)=>{
    const a=live.find(s=>s.elapsedMs>=from*1000)??live.at(-1)
    const b=live.filter(s=>s.elapsedMs<=to*1000).at(-1)
    const delta=(b.elapsedMs-a.elapsedMs)/1000
    if(delta<=0)return null
    return {fromSec:a.elapsedMs/1000,toSec:b.elapsedMs/1000,editsPerSec:(b.client.edits-a.client.edits)/delta,
      requestsPerSec:(b.client.httpRequests-a.client.httpRequests)/delta,
      savesPerSec:(b.client.saves.n-a.client.saves.n)/delta,reviewA300P95:b.routes.reviewA.last300s.p95}
  }
  Object.assign(brief,{samples:r.sampleCount,live:live.length,counters:c,scheduledBackups:r.scheduledBackups,
    kept:r.fakeWebdavFilesKept,convergence:r.convergence,latency:r.latency,reviewA:review,
    hours:Array.from({length:Math.ceil(seconds/3600)},(_,i)=>interval(3600*i,Math.min(+seconds,(i+1)*3600))),
    halfHours:r.halfHours,hostPeakBytes:Math.max(...live.map(s=>s.host.memoryCurrent))})
}
// Online validation precedes teardown. Final verification also checks
// the exit evidence and is repeatable without rewriting the summary.
if (mode) fs.writeFileSync(dir+'/summary.json',JSON.stringify(brief,null,2)+'\n',{mode:0o600,flag:'wx'})
else assert.deepEqual(JSON.parse(read('summary.json')), JSON.parse(JSON.stringify(brief)))
console.log(mode ? 'Validated running stage' : 'Verified completed stage',stage)
