import fs from 'node:fs'
import {createInterface} from 'node:readline'
import {reviewHours,serverHours,verifyServerHours} from './soak-evidence.ts'
const dir=process.argv[2], seconds=Number(process.argv[3])
const samples=fs.readFileSync(dir+'/samples.jsonl','utf8').trim().split('\n').map(line=>JSON.parse(line))
const first=samples[0]
fs.writeFileSync(dir+'/review-hours.json',JSON.stringify(reviewHours(samples,seconds),null,2)+'\n',{mode:0o600,flag:'wx'})
const evidence=await serverHours(createInterface({input:process.stdin,crlfDelay:Infinity}),first.at-first.elapsedMs,seconds)
fs.writeFileSync(dir+'/server-hours.json',JSON.stringify(evidence,null,2)+'\n',{mode:0o600,flag:'wx'})
const result=JSON.parse(fs.readFileSync(dir+'/result.json','utf8'))
verifyServerHours(evidence,Date.parse(result.startedAt),seconds,result.http.routes)
