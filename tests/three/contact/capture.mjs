import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

// The first trail retains the 120 Hz timing of the 1,295-pose control run.
// A third column means drag the actual canvas by that many CSS pixels.
export const routes={
  play:[[624,[]],[30,['w']],[10,['w','a']],[10,['w','d']],[16,['w']],
    [150,['w','ShiftLeft']],[158,['s','ShiftLeft']],[1,['s','ShiftLeft','Space']],
    [115,['s','ShiftLeft']],[180,[]]],
  stress:[[12,[]],[48,['w','ShiftLeft']],[18,['w','a','ShiftLeft'],240],
    [18,['w','d','ShiftLeft'],-350],[12,['s','d','ShiftLeft'],360],
    [18,['a','ShiftLeft'],-450],[18,['d','ShiftLeft'],500],[60,[]],
    [60,['w','ShiftLeft']],[20,['s','ShiftLeft'],-450],[20,['d','ShiftLeft'],300],
    [20,['a','ShiftLeft'],-360],[12,['w','d','ShiftLeft'],260],[12,['w','a','ShiftLeft'],-280],
    [1,['w','ShiftLeft','Space']],[85,['w','ShiftLeft']],[30,[]],[12,['a']],[12,['d']],[12,['s']],[100,[]]],
}
export const hash=data=>createHash('sha256').update(data).digest('hex')

// This function is serialized by Playwright. Read the fitted, visible
// SkinnedMesh buffers in the page instead of decoding a rest GLB off-line.
function install(){
  const s=window.serin,actor=s.actor,bones=actor.skeleton.bones
  const canvas=document.querySelector('#game')
  let pieces,run
  function bytes(array){
    const raw=new Uint8Array(array.buffer,array.byteOffset,array.byteLength)
    let text=''
    for(let i=0;i<raw.length;i+=8192)text+=String.fromCharCode(...raw.subarray(i,i+8192))
    return btoa(text)
  }
  function packed(a,Type=Float32Array){
    if(!a.isInterleavedBufferAttribute&&!a.normalized&&a.array instanceof Type)return a.array
    const values=new Type(a.count*a.itemSize)
    for(let i=0,k=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)values[k++]=a.getComponent(i,j)
    return values
  }
  function piece(mesh){
    const g=mesh.geometry, {position,skinWeight,skinIndex}=g.attributes
    const name=mesh.userData.name, indices=g.index
    if(!mesh.visible||mesh.skeleton!==actor.skeleton||!indices||indices.count%3||
      !position||!skinWeight||!skinIndex||position.itemSize!==3||skinIndex.itemSize!==4||
      position.count!==skinIndex.count||position.count!==skinWeight.count)throw Error('Invalid skin '+name)
    const targets=g.morphAttributes.position??[], samples=new Set([0,position.count>>1,position.count-1])
    if(targets.length!== (mesh.morphTargetInfluences?.length??0))throw Error('Morph layout changed '+name)
    const xyz=packed(position),watched=[position,skinWeight,skinIndex,indices,...targets]
    const header={name,material:mesh.material.name,bind:mesh.bindMatrix.toArray(),vertices:position.count,
      xyz:bytes(xyz),idx:bytes(packed(indices,Uint32Array)),bones:bytes(packed(skinIndex,Uint16Array)),
      weights:bytes(packed(skinWeight)),targets:targets.map((a,slot)=>{
        const d=packed(a)
        if(d.length!==xyz.length)throw Error('Incompatible target '+name)
        const delta=g.morphTargetsRelative?d:d.map((v,k)=>v-xyz[k])
        let peak=0,which=0
        for(let i=0;i<delta.length;i++)if(Math.abs(delta[i])>peak){peak=Math.abs(delta[i]);which=i}
        if(peak)samples.add(Math.floor(which/3))
        return {name:a.name||'slot'+slot,xyz:bytes(delta)}
      })}
    return {mesh,g,header,targets,watched,versions:watched.map(a=>a.version),samples:[...samples]}
  }
  window.addEventListener('keydown',e=>{
    if(run&&e.isTrusted&&!e.repeat)run.keys.push([run.count,e.code])
  },true)
  let down
  canvas.addEventListener('pointerdown',e=>{if(e.isTrusted)down=[e.clientX,s.view.yaw]})
  canvas.addEventListener('pointerup',e=>{
    if(run&&e.isTrusted&&down)run.drags.push([run.count,e.clientX-down[0],s.view.yaw-down[1]])
    down=null
  })
  const matrix=actor.root.matrixWorld.clone(),point=actor.eye.clone()
  const palette=bones.length*16
  let stride,look
  window.__threeContacts={
    fit(name){
      look=name
      s.stopInput()
      s.neutral(false)
      s.look(name)
      s.light('warm')
      s.speed=1
      s.motion.physics.wind=0
      s.motion.physics.bearing=90
      s.choose('Play')
      s.tick(0)
      if(actor.state.look!==name||!actor.state.elastic||!s.motion.physics.enabled||
        actor.figure.bustStrength!==1||Object.values(actor.shape).some(Boolean))throw Error('Unexpected fitting state')
      pieces=actor.sets.get(name).map(piece)
      stride=palette+pieces.reduce((n,p)=>n+p.targets.length,0)
      return {look,style:actor.state.style,joints:bones.map(b=>b.name),stride,
        pieces:pieces.map(p=>p.header),shape:{...actor.shape},strength:actor.figure.bustStrength}
    },
    start(kind){
      s.stopInput()
      s.neutral(false)
      s.choose('Play')
      if(kind==='play'){
        // Session starts in Idle. Request the controller's real intro so
        // the same smile, hold and transition precede the walking section.
        s.motion.select('Play',true)
        s.frameView('face',true)
      }else s.frameView('follow',true)
      if(kind==='bind')s.neutral(true)
      if(kind==='clips')s.choose('Idle')
      run={kind,count:0,keys:[],drags:[],draws:0,motions:[],introExit:null,peakRun:0}
    },
    clip(name){
      if(!s.modes.includes(name)||name==='Play')throw Error('No preview '+name)
      s.choose(name)
      s.tick(0)
      return s.lastFrame
    },
    read({count,expected,clip,first}){
      const raw=new Float32Array(count*stride),checks=[],labels=[]
      const c=s.controller
      if(expected&&Object.entries(expected).some(([k,v])=>s.motion.input[k]!==v))
        throw Error('Input mismatch '+run.count+' '+JSON.stringify(s.motion.input))
      for(let i=0;i<count;i++){
        const frame=run.count++,offset=i*stride
        if(clip){
          s.seek(first+i)
          if(c.mode!==clip||s.frame!==first+i)throw Error('Seek mismatch '+clip+' '+(first+i))
        }
        s.tick(frame&&!clip?1/120:0)
        if(run.kind==='play'&&!c.intro&&run.introExit===null){
          run.introExit=frame
          s.frameView('follow',true)
        }
        if(actor.state.look!==look||window.serin!==s||s.motion.physics.wind!==0||
          !actor.state.elastic||s.reference.active!==(run.kind==='bind'))throw Error('Session changed during capture')
        const motion=clip||c.motion
        const change=run.motions.at(-1)?.[1]!==motion
        if(change)run.motions.push([frame,motion])
        if(motion==='Run')run.peakRun=Math.max(c.speed,run.peakRun)
        if(change||frame%120===0){s.draw();run.draws++}
        const matrixData=actor.skeleton.boneMatrices
        raw.set(matrixData.subarray(0,palette),offset)
        let cursor=offset+palette
        for(let k=0;k<pieces.length;k++){
          const p=pieces[k],m=p.mesh
          if(!m.visible||m.geometry!==p.g||(m.morphTargetInfluences?.length??0)!==p.targets.length||
            p.watched.some((a,i)=>a.version!==p.versions[i])||
            p.targets.some((t,j)=>p.g.morphAttributes.position[j]!==t))throw Error('Unstable basis '+p.header.name)
          // The submitted clothes all have attached binds. A changed post
          // transform must be handled explicitly instead of silently ignored.
          matrix.multiplyMatrices(m.matrixWorld,m.bindMatrixInverse)
          if(matrix.elements.some((v,j)=>Math.abs(v-Number(j%5===0))>1e-6))throw Error('Unattached bind '+p.header.name)
          if(p.targets.length){raw.set(m.morphTargetInfluences,cursor);cursor+=p.targets.length}
          if(change||frame%120===0)for(const vertex of p.samples){
            m.getVertexPosition(vertex,point).applyMatrix4(m.matrixWorld)
            checks.push([i,k,vertex,...point.toArray()])
          }
        }
        if(cursor!==offset+stride)throw Error('Invalid matrix width')
        labels.push([motion,clip?first+i:frame,c.phase,c.speed,c.heading,c.position.x,c.position.z])
      }
      if(raw.some(v=>!Number.isFinite(v)))throw Error('Nonfinite pose')
      return {raw:bytes(raw),checks,labels}
    },
    end(){
      const result={...run,stopSpeed:s.controller.speed}
      run=null
      s.stopInput()
      return result
    }
  }
  return {looks:[...actor.sets.keys()],clips:s.modes.filter(n=>n!=='Play')}
}

async function trail(page,kind,clips,step){
  const call=(method,arg)=>page.evaluate(([m,a])=>window.__threeContacts[m](a),[method,arg])
  const blocks=[]
  await call('start',kind)
  const chunk=async arg=>blocks.push(await call('read',arg))
  if(kind==='clips'){
    for(const clip of clips){
      const last=await call('clip',clip)
      for(let first=0;first<=last;first+=step)await chunk({clip,first,count:Math.min(step,last+1-first)})
    }
  }else{
    await chunk({count:1})
    let held=[]
    for(const [count,keys,drag] of routes[kind]??[]){
      for(const key of held)if(!keys.includes(key))await page.keyboard.up(key)
      for(const key of keys)if(!held.includes(key))await page.keyboard.down(key)
      held=keys
      if(drag){
        await page.mouse.move(640-drag/2,360)
        await page.mouse.down()
        await page.mouse.move(640+drag/2,360,{steps:4})
        await page.mouse.up()
      }
      const expected={forward:+keys.includes('w')-keys.includes('s'),right:+keys.includes('d')-keys.includes('a'),
        run:keys.includes('ShiftLeft'),evade:keys.includes('Space')}
      for(let i=0;i<count;i+=step)await chunk({count:Math.min(step,count-i),expected})
    }
  }
  const proof=await call('end')
  const motions=proof.motions.map(x=>x[1])
  if(kind in routes){
    assert.equal(proof.count,kind==='play'?1295:601)
    assert.equal(proof.stopSpeed,0)
    assert.equal(proof.keys.length,kind==='play'?6:19)
    assert(proof.peakRun>2&&motions.includes('Dodge')&&motions.includes('Stop')&&motions.at(-1)==='Idle')
    if(kind==='play'){
      assert(proof.introExit>0&&proof.introExit<624&&motions[0]==='Smile'&&motions.includes('Turn'))
    }else{
      assert.equal(proof.drags.length,10)
      assert(proof.drags.every(([,dx,dyaw])=>dx*dyaw<0))
    }
  }else if(kind==='clips')assert.deepEqual(motions,clips)
  return {proof,blocks}
}

export async function capture({url,looks,modes,clips},consume){
  const endpoint=new URL(url)
  assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname),'Serve on loopback')
  endpoint.searchParams.set('qa','')
  endpoint.searchParams.set('manual','')
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
  const errors=[],assets={}
  try{
    const page=await browser.newPage({viewport:{width:1280,height:720}})
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/\/models\/[^/]+\.glb$|\/assets\/index-[^/]+\.js$/,async route=>{
      const res=await route.fetch()
      try{
        assert.ok(res.ok())
        const path=new URL(route.request().url()).pathname
        const sum=hash(await res.body())
        assert(!assets[path]||assets[path]===sum,'Changed resource '+path)
        assets[path]=sum
        await route.fulfill({response:res})
      }finally{await res.dispose()}
    })
    const response=await page.goto(endpoint.href,{waitUntil:'commit'})
    assets[endpoint.pathname]=hash(await response.body())
    await page.waitForFunction(()=>window.threeReady&&window.serin,null,{timeout:90000})
    await page.locator('#game').focus()
    const live=await page.evaluate(install)
    for(const name of looks??live.looks){
      assert(live.looks.includes(name),'No look '+name)
      assert(assets['/models/'+(name==='Street'?'Serin':name)+'.glb'],'Missing loaded look '+name)
      const start=performance.now()
      const header=await page.evaluate(n=>window.__threeContacts.fit(n),name)
      const trails=[]
      for(const m of modes)trails.push(await trail(page,m,clips??live.clips,64))
      assert.deepEqual(errors,[])
      const ms=performance.now()-start
      await consume({header,trails,browser:browser.version(),assets:{...assets},captureMs:Math.round(ms)})
    }
  }finally{await browser.close()}
}
