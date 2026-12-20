import assert from 'node:assert/strict'
import {Search,Tree} from './geometry.mjs'

function values(text,Type=Float32Array){
  const b=Buffer.from(text,'base64')
  return new Type(b.buffer,b.byteOffset,b.byteLength/Type.BYTES_PER_ELEMENT)
}
const mm=p=>Array.from(p,x=>Math.round(x*1e6)/1000)
const rounded=v=>Math.round(v*1e6)/1e6
const isHand=/^(hand|thumb|index|middle|ring|pinky)_/
const isArm=/^(upperarm|lowerarm)_/

// Triangles are partitioned once using the actual fitted rest coordinates
// and dominant influences. Do not split the same face across two regions.
function classify(name,y,x,bone){
  if(isHand.test(bone))return ['limb','hand'+bone.at(-1).toUpperCase()]
  if(isArm.test(bone)){
    // The proximal shoulder is a continuous, stitched joint.
    if(bone.startsWith('upperarm')&&(y>1.37||Math.abs(x)<.158))return ['join','shoulder']
    return ['limb',bone.split('_')[0]+bone.at(-1).toUpperCase()]
  }
  const tag=name.split(' · ').at(-1)
  if(name.startsWith('Office · ')){
    if(tag==='Skirt'||tag==='Facing')return ['skirt','skirt']
    if(tag==='Lining'&&y<1.10||y<.74)return ['inside','underlayer']
  }
  if(name.startsWith('Daily · ')){
    if(name.includes(' · Sash · '))return ['core','sash']
    if(['Skirt','Tape','Leather'].includes(tag)&&y>.68&&y<1.106)return ['skirt','skirt']
    if(y<1.048&&Math.abs(x)<.22&&['Skin','Shorts','Socks','Shoe','Rubber','Suede','Foxing'].includes(tag))
      return ['inside','underlayer']
  }
  if(name.includes(' · Train · '))return ['core','train']
  return ['core',y<.69?'leg':y<1.05?'hip':y<1.23?'waist':y<1.415?'chest':'neck']
}

function model(header){
  const {pieces,joints}=header
  const size=pieces.reduce((n,p)=>n+p.vertices,0)
  const rest=new Float32Array(size*3),xyz=new Float64Array(size*3)
  const joint=new Uint16Array(size*4),weight=new Float32Array(size*4)
  const dominant=new Uint16Array(size),starts=[],channels=[]
  const faces=[],owners=[],ordinal=[],roles=[],bones=[],regions={}
  const regionSizes={}
  let base=0
  for(const [part,p] of pieces.entries()){
    assert(p.name.startsWith(header.look+' · '),'Foreign outfit '+p.name)
    assert(p.bind.every((v,k)=>Math.abs(v-Number(k%5===0))<1e-6),'Nonidentity mesh bind '+p.name)
    const pos=values(p.xyz),indices=values(p.idx,Uint32Array)
    const ids=values(p.bones,Uint16Array),w=values(p.weights)
    assert(pos.length===p.vertices*3&&w.length===p.vertices*4&&ids.length===w.length)
    starts.push(base*3)
    rest.set(pos,base*3)
    weight.set(w,base*4)
    for(let i=0;i<p.vertices;i++){
      const k=i*4
      let best=k,sum=0
      for(let slot=k;slot<k+4;slot++){
        assert(ids[slot]<joints.length&&w[slot]>=0)
        if(w[slot]>w[best])best=slot
        sum+=w[slot]
        joint[base*4+slot]=ids[slot]*12
      }
      assert(Math.abs(sum-1)<1e-4,'Invalid skin sum '+p.name)
      dominant[base+i]=ids[best]
    }
    for(const target of p.targets){
      const d=values(target.xyz),ids=[],delta=[]
      assert.equal(d.length,pos.length)
      for(let i=0;i<d.length;i+=3){
        if(!d[i]&&!d[i+1]&&!d[i+2])continue
        ids.push(base*3+i);delta.push(d[i],d[i+1],d[i+2])
      }
      channels.push({name:target.name,ids:Int32Array.from(ids),delta:Float32Array.from(delta)})
    }
    for(let i=0;i<indices.length;i+=3){
      const a=base+indices[i],b=base+indices[i+1],c=base+indices[i+2]
      assert(Math.max(a,b,c)<base+p.vertices)
      const x=(rest[a*3]+rest[b*3]+rest[c*3])/3
      const y=(rest[a*3+1]+rest[b*3+1]+rest[c*3+1])/3
      const A=dominant[a],B=dominant[b],C=dominant[c]
      let j=B===C?B:A
      // Keep wrist and fingertip boundary triangles with their limb.
      for(const id of [A,B,C]){
        if(isHand.test(joints[id])){j=id;break}
        if(isArm.test(joints[id]))j=id
      }
      const [region,label]=classify(p.name,y,x,joints[j])
      regionSizes[label]=(regionSizes[label]??0)+1
      if(region!=='join')(regions[region]??=[]).push(faces.length/3)
      faces.push(a*3,b*3,c*3)
      owners.push(part);ordinal.push(i/3);roles.push(label);bones.push(joints[j])
    }
    base+=p.vertices
  }
  assert.equal(header.stride,joints.length*16+channels.length)
  for(const name of ['handL','handR','upperarmL','upperarmR','lowerarmL','lowerarmR','chest','hip'])
    assert(regionSizes[name]>0,'Missing region '+name)
  const skirt=['Daily','Office'].includes(header.look)
  if(skirt)assert(regions.skirt?.length&&regions.inside?.length,'Incomplete skirt regions')
  const indices=Uint32Array.from(faces)
  const trees=Object.fromEntries(Object.entries(regions).map(([key,ids])=>[key,new Tree(ids,indices,rest)]))
  const pairs=[[trees.limb,trees.core]]
  if(skirt)pairs.push([trees.limb,trees.skirt],[trees.limb,trees.inside],[trees.inside,trees.skirt])
  const palette=new Float64Array(joints.length*12)
  const corrected=new Float64Array(rest.length)
  const ranges={}
  function pose(raw,offset,heading,x,z){
    // Rebase into actor space for tighter bounds. Keep the palette as
    // uploaded by Three, including the garment's secondary-motion bones.
    const co=Math.cos(heading),si=Math.sin(heading)
    for(let k=0,j=offset;k<palette.length;k+=12,j+=16){
      for(let i=0;i<4;i++){
        const q=j+i*4,a=raw[q]-(i===3?x:0),b=raw[q+2]-(i===3?z:0)
        palette[k+i]=co*a-si*b
        palette[k+i+4]=raw[q+1]
        palette[k+i+8]=si*a+co*b
      }
    }
    corrected.set(rest)
    let slot=offset+joints.length*16
    for(const {name,ids,delta} of channels){
      const w=raw[slot++]
      const r=ranges[name]??=[Infinity,-Infinity]
      r[0]=Math.min(r[0],w);r[1]=Math.max(r[1],w)
      if(!w)continue
      for(let i=0,k=0;i<ids.length;i++,k+=3){
        const v=ids[i]
        corrected[v]+=w*delta[k];corrected[v+1]+=w*delta[k+1];corrected[v+2]+=w*delta[k+2]
      }
    }
    skin(corrected,joint,weight,palette,xyz)
  }
  function detail(i){
    const a=indices[i*3],b=indices[i*3+1],c=indices[i*3+2]
    const center=[0,1,2].map(k=>(rest[a+k]+rest[b+k]+rest[c+k])/3)
    return {mesh:pieces[owners[i]].name,slot:owners[i],triangle:ordinal[i],bone:bones[i],
      region:roles[i],bindCentroidMm:mm(center)}
  }
  return {pose,xyz,starts,ranges,regionSizes,detail,pairs,trees:Object.values(trees),
    search:new Search(indices,xyz),roles,owners,faces:indices.length/3,vertices:size}
}

function skin(p,joint,weight,m,out){
  for(let i=0,k=0;i<p.length;i+=3,k+=4){
    const x=p[i],y=p[i+1],z=p[i+2]
    let a=0,b=0,c=0
    for(let n=k;n<k+4;n++){
      const w=weight[n],j=joint[n]
      if(!w)continue
      a+=w*(m[j]*x+m[j+1]*y+m[j+2]*z+m[j+3])
      b+=w*(m[j+4]*x+m[j+5]*y+m[j+6]*z+m[j+7])
      c+=w*(m[j+8]*x+m[j+9]*y+m[j+10]*z+m[j+11])
    }
    out[i]=a;out[i+1]=b;out[i+2]=c
  }
}

export function solve({header,trails,browser,assets,captureMs}){
  const t0=performance.now(),m=model(header),setupMs=Math.round(performance.now()-t0)
  const report={look:header.look,browser,assets,style:header.style,shape:header.shape,strength:header.strength,
    joints:header.joints.length,meshes:header.pieces.length,vertices:m.vertices,triangles:m.faces,
    regions:m.regionSizes,channels:m.ranges,scenario:{},captureMs,setupMs}
  let tick=0,compared=0,maxMm=0,skinMs=0,refitMs=0,searchMs=0
  for(const {proof,blocks} of trails){
    let index=0
    const stage={proof,contactFrames:0,pairs:0,groups:{}}
    report.scenario[proof.kind]=stage
    for(const block of blocks){
      const raw=values(block.raw)
      assert.equal(raw.length,block.labels.length*header.stride)
      let cursor=0
      for(let i=0;i<block.labels.length;i++,index++,tick++){
        const [motion,frame,phase,speed,heading,x,z]=block.labels[i]
        const begin=performance.now()
        m.pose(raw,i*header.stride,heading,x,z)
        const skinned=performance.now()
        while(block.checks[cursor]?.[0]===i){
          const [,part,vertex,X,Y,Z]=block.checks[cursor++]
          const off=m.starts[part]+vertex*3
          const c=Math.cos(heading),s=Math.sin(heading)
          const error=1000*Math.hypot(m.xyz[off]-(c*(X-x)-s*(Z-z)),m.xyz[off+1]-Y,
            m.xyz[off+2]-(s*(X-x)+c*(Z-z)))
          assert(error<.01,'CPU skin and Three.getVertexPosition differ by '+error+' mm on '+header.pieces[part].name)
          maxMm=Math.max(maxMm,error);compared++
        }
        for(const tree of m.trees)tree.refit(m.xyz)
        const refit=performance.now()
        let hits
        function save(a,b,length,point){
          hits??={}
          const key=m.roles[a]+'/'+m.roles[b]+' '+m.owners[a]+'-'+m.owners[b]
          const h=hits[key]??={pairs:0,line:0,peak:0}
          h.pairs++;h.line+=length
          if(length>h.peak){h.peak=length;h.a=a;h.b=b;h.point=mm(point)}
        }
        for(const [a,b] of m.pairs)m.search.intersect(a,b,tick,save)
        const done=performance.now()
        skinMs+=skinned-begin;refitMs+=refit-skinned;searchMs+=done-refit
        if(!hits)continue
        stage.contactFrames++
        for(const [key,h] of Object.entries(hits)){
          stage.pairs+=h.pairs
          const g=stage.groups[key]??={frames:0,pairs:0,ranges:[]}
          g.frames++;g.pairs+=h.pairs
          const previous=g.ranges.at(-1)
          if(previous&&previous[0]===motion&&previous[2]+1===frame)previous[2]=frame
          else g.ranges.push([motion,frame,frame])
          if(!g.worst||h.line>g.worst.lineMm){
            g.worst={motion,frame,index,phase:rounded(phase),speed:rounded(speed),pairs:h.pairs,
              lineMm:rounded(h.line),longestMm:rounded(h.peak),actorPositionMm:h.point,
              source:m.detail(h.a),target:m.detail(h.b)}
          }
        }
      }
      assert.equal(cursor,block.checks.length)
    }
    assert.equal(index,proof.count)
  }
  assert(compared>0)
  report.frames=tick
  report.threeCrosscheck={points:compared,maxMm:rounded(maxMm)}
  report.timeMs={skin:Math.round(skinMs),refit:Math.round(refitMs),search:Math.round(searchMs),
    total:Math.round(performance.now()-t0)}
  return report
}
