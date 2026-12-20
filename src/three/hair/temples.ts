import type { SkinnedMesh } from 'three'

// Recess the opaque centre seam and the very end of the tucked temple
// behind the graduated root hairs. Keep the head and the comb paths intact.
export function tuckPart(mesh:SkinnedMesh){
  const original=new Float32Array(mesh.geometry.getAttribute('position').array)
  const tapered=original.slice()
  for(let p=0;p<tapered.length;p+=3){
    const x=Math.abs(original[p]),y=original[p+1],z=original[p+2]
    if(x>.058&&y>1.599&&y<1.634&&z>.057&&z<.099){
      const w=Math.min(1,(1.634-y)/.012,(y-1.599)/.011,(z-.057)/.012,(.099-z)/.016)
      tapered[p]-=Math.sign(original[p])*.0032*w
      tapered[p+1]+=.0015*w
    }
    if(x>.015||z<.134||y<1.679||y>1.7)continue
    const w=(1-x/.015)*Math.min(1,(1.7-y)/.008,(z-.134)/.006)
    tapered[p+1]+=.0024*w
    tapered[p+2]-=.0042*w
  }
  return {original,tapered}
}

// A few open loops from the swept-back temple. They enter the same guide
// atlas as the combed hair, inheriting the head and side-lock animation.
export function templeGuides(mesh:SkinnedMesh){
  const rows=21, locks=5, vertices=2*locks*rows*3
  const position=new Float32Array(vertices*3),uv=new Float32Array(vertices*2)
  const joints=new Uint16Array(vertices*4),weights=new Float32Array(vertices*4)
  const bones=mesh.skeleton.bones
  const head=bones.findIndex(b=>b.name==='head')
  if(head<0)throw Error('머리 관절이 없습니다.')
  let v=0
  for(const sign of [-1,1]){
    const side=sign<0?'r':'l'
    const lock=bones.findIndex(b=>b.name==='lock_'+side+'_1')
    for(let i=0;i<locks;i++){
      const u=i/(locks-1),phase=i*2.7+sign*.46
      const length=[57,103,88,136,96][i]+sign*5
      for(let j=0;j<rows;j++){
        const t=j/(rows-1),arc=Math.sin(Math.PI*t)
        const lift=1-(1-t)**5
        const width=(1.4+3.8*arc)*(1-.72*t**3)
        const x=63+3*u+lift*(6+7*u)+arc*(4+3*u)+Math.sin(t*6+phase)*(1+3.4*lift)-9*t*t
        const y=1641-10*u-t*length
        const z=85-14*u+lift*(6-3*u)+4.6*arc*Math.sin(8*t+phase)+t*t*(10+7*Math.cos(phase))
        const w=lock<0?0:.28*t*t
        for(let k=-1;k<=1;k++,v++){
          position[3*v]=sign*(x+(.74*k+.38*(1-k*k))*width)*.001
          position[3*v+1]=y*.001
          position[3*v+2]=(z-.87*k*width)*.001
          uv[2*v]=(k+1)*.5
          uv[2*v+1]=t
          joints[4*v]=head
          joints[4*v+1]=Math.max(0,lock)
          weights[4*v]=1-w
          weights[4*v+1]=w
        }
      }
    }
  }
  const data:Record<string,ArrayLike<number>>={position,uv,matricesIndices:joints,matricesWeights:weights}
  return {material:{name:'Onyx · veil'},getVerticesData:(k:string)=>data[k]}
}
