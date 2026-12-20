// node tests/three/contacts.mjs --help
import {parseArgs} from 'node:util'
import {mkdir,writeFile,readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {serialize,deserialize} from 'node:v8'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import assert from 'node:assert/strict'
import {solve} from './contact/solve.mjs'

if(!isMainThread)parentPort.postMessage(solve(workerData))
else await main()

async function main(){
  const {values:v}=parseArgs({options:{
    url:{type:'string',default:'http://127.0.0.1:5173/three.html'},out:{type:'string'},
    look:{type:'string',multiple:true},mode:{type:'string',multiple:true},
    clip:{type:'string',multiple:true},jobs:{type:'string',default:'2'},
    save:{type:'boolean'},replay:{type:'string'},strict:{type:'boolean'},help:{type:'boolean'},
  }})
  if(v.help){
    console.log(`node tests/three/contacts.mjs --url http://127.0.0.1:4173/ --out NEW_DIRECTORY
  --look Street --look Office   Restrict to one or more active looks (default all)
  --mode play|stress|bind|clips  Repeatable, defaults to all four
  --clip Dodge                  Limit preview clips by name, repeatable
  --jobs 2                      Concurrent CPU workers (1 to 3)
  --save                        Retain large per-look input snapshots for replay
  --replay DIRECTORY            Read one's own saved snapshots instead of opening Edge
  --strict                      Return status 1 if any crossings are reported
  node tests/three/contact/tests.mjs verifies the geometric kernel`)
    return
  }
  const jobs=Number(v.jobs)
  assert(Number.isInteger(jobs)&&jobs>=1&&jobs<=3)
  const list=a=>a?[...new Set(a.flatMap(x=>x.split(',')))]:undefined
  const looks=list(v.look),clips=list(v.clip),all=['play','stress','bind','clips']
  const modes=list(v.mode)??(clips?['clips']:all)
  assert(modes.every(k=>all.includes(k))&&(!clips||modes.includes('clips')))
  assert(!v.replay||!clips,'Replay all captured preview clips together')
  const out=v.out??join('.work','threeContact12','test-'+Date.now())
  await mkdir(out,{recursive:true})
  const pending=new Set(),reports=[],names=new Set(),started=performance.now()
  let failure
  async function consume(packet){
    const name=packet.header.look
    assert(/^[A-Za-z]+$/.test(name)&&!names.has(name),'Bad or repeated look '+name)
    names.add(name)
    if(v.replay&&v.mode)packet.trails=packet.trails.filter(t=>modes.includes(t.proof.kind))
    assert(packet.trails.length,'No recorded poses for '+name)
    if(pending.size>=jobs)await Promise.race(pending)
    if(failure)throw failure
    if(v.save)await writeFile(join(out,name+'.bin'),serialize(packet),{flag:'wx'})
    const job=new Promise((resolve,reject)=>{
      const worker=new Worker(new URL(import.meta.url),{workerData:packet})
      worker.once('error',reject)
      worker.once('message',resolve)
      worker.once('exit',code=>reject(Error(name+' worker stopped before reporting, status '+code)))
    }).then(async r=>{
      await writeFile(join(out,name+'.json'),JSON.stringify(r,null,2)+'\n',{flag:'wx'})
      const hits=Object.fromEntries(Object.entries(r.scenario).map(([k,t])=>[k,t.contactFrames]))
      console.log(name,r.frames,'poses, contact frames',hits,'max skin error',r.threeCrosscheck.maxMm,'mm')
      reports.push({look:name,frames:r.frames,contactFrames:hits,skinErrorMm:r.threeCrosscheck.maxMm,
        captureMs:r.captureMs,timeMs:r.timeMs,report:name+'.json'})
    }).catch(e=>{failure??=e}).finally(()=>pending.delete(job))
    pending.add(job)
  }
  try{
    if(v.replay){
      const files=(await readdir(v.replay)).filter(f=>/^[A-Za-z]+\.bin$/.test(f)).sort()
      for(const file of files){
        if(looks&&!looks.includes(file.slice(0,-4)))continue
        const packet=deserialize(await readFile(join(v.replay,file)))
        assert.equal(packet.header.look+'.bin',file)
        await consume(packet)
      }
    }else{
      const {capture}=await import('./contact/capture.mjs')
      await capture({url:v.url,looks,modes,clips},consume)
    }
  }finally{await Promise.all(pending)}
  if(failure)throw failure
  assert(reports.length&&reports.length===names.size&&(!looks||looks.length===names.size))
  reports.sort((a,b)=>a.look.localeCompare(b.look))
  const hits=reports.reduce((n,r)=>n+Object.values(r.contactFrames).reduce((s,v)=>s+v,0),0)
  const summary={replay:!!v.replay,workers:jobs,ms:Math.round(performance.now()-started),
    frames:reports.reduce((n,r)=>n+r.frames,0),contactFrames:hits,
    method:'Three.js world bone palette and relative morphs. Play and stress at 120 Hz, preview keys at 90 Hz.',
    scope:'Arm and hand versus the remaining garment and torso, plus the Daily and Office underlayer versus skirt.',
    exclusions:'Proximal shoulder joint, shared triangle edges, tangency, coplanar faces, lines <= 0.001 mm, hair and between-sample motion.',
    units:'Indices start at zero. Clip frames are local. Positions in mm are relative to avatar origin and facing. Crossing line length is not penetration depth.',
    reports}
  await writeFile(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
  console.log('Saved',join(out,'summary.json'),hits+'/'+summary.frames,'poses with crossings')
  if(v.strict&&hits)process.exitCode=1
}
