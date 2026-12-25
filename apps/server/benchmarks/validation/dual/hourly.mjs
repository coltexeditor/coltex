import fs from 'node:fs'
import {createInterface} from 'node:readline'
import {serverHours,verifyServerHours} from './soak-evidence.ts'
const dir=process.argv[2], seconds=Number(process.argv[3])
const first=JSON.parse(fs.readFileSync(dir+'/samples.jsonl','utf8').split('\n',1)[0])
const evidence=await serverHours(createInterface({input:process.stdin,crlfDelay:Infinity}),first.at-first.elapsedMs,seconds)
fs.writeFileSync(dir+'/server-hours.json',JSON.stringify(evidence,null,2)+'\n',{mode:0o600,flag:'wx'})
const result=JSON.parse(fs.readFileSync(dir+'/result.json','utf8'))
verifyServerHours(evidence,Date.parse(result.startedAt),seconds,result.http.routes)
