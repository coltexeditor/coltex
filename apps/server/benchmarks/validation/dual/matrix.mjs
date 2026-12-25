// Shared by the planner, launcher and result verifier. No default host.
import { pathToFileURL } from 'node:url'
export const hosts = {
  large: { ip:process.env.CT_LARGE_HOST || 'offline', cpu:4, gib:8, slots:'auto', preflight:['smoke','data','permissions','pilot'], matrix:['G2','G4','G3','G','F'] },
  small: { ip:process.env.CT_SMALL_HOST || 'offline', cpu:2, gib:4, slots:1, preflight:['smoke','pilot'], matrix:['A','B','C','D','E'] },
}
const capacity = {
  A:[1,2,1], B:[2,2,1], C:[2,4,1], D:[2,4,2], E:[2,4,'auto'], F:[4,4,2],
  G:[4,8,'auto'], G2:[4,8,2], G3:[4,8,3], G4:[4,8,4],
}
export function plan(role, batch='all') {
  if (!Object.hasOwn(hosts,role)) throw Error('Choose large or small')
  const h=hosts[role]
  const batches={preflight:h.preflight, matrix:h.matrix, long:['soak'], all:[...h.preflight,...h.matrix,'soak']}
  if (!Object.hasOwn(batches,batch)) throw Error('Choose preflight, matrix, long or all')
  return batches[batch].map(stage=>{
    const [cpu,gib,slots]=capacity[stage]??[h.cpu,h.gib,h.slots]
    const shared=cpu!==h.cpu || gib!==h.gib
    const kind=capacity[stage]?'capacity':(['data','permissions'].includes(stage)?'fixture':'soak')
    const [seconds,release]=({smoke:[110,15],pilot:[480,60],soak:[28800,900]})[stage]??[kind==='fixture'?0:stage==='A'?900:600,0]
    return {role,ip:h.ip,stage,kind,mode:shared?'shared':'host',cpu,gib,slots,seconds,release}
  })
}
export function stagePlan(role,stage) {
  const p=plan(role).find(x=>x.stage===stage)
  if (!p) throw Error('Invalid stage for '+role+': '+stage)
  return p
}
export function checkHost(role,cpus,memKiB) {
  const {cpu,gib}=hosts[role]
  if (+cpus!==cpu || !(memKiB>=gib*1048576*0.9 && memKiB<=gib*1048576))
    throw Error('Wrong CPU or memory for '+role+': '+cpus+' CPU, '+memKiB+' KiB')
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [op,role,a,b]=process.argv.slice(2)
  if (op==='check') checkHost(role,a,b)
  else if(op==='stages') console.log(plan(role,a).map(p=>p.stage).join(' '))
  else if(op==='stage') {
    const p=stagePlan(role,a)
    console.log([p.kind,p.mode,p.cpu,p.gib,p.slots,p.seconds,p.release,p.ip].join(' '))
  } else if(op==='plan') for(const p of plan(role,a)) console.log(Object.entries(p).map(([k,v])=>k+'='+v).join(' '))
  else throw Error('Invalid action')
}
