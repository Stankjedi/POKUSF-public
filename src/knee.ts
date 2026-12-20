import { Quaternion } from '@babylonjs/core/Maths/math.vector'
import { Correction, type FitMesh } from './three/figure/response'
import type { PoseRig } from './three/motion/rig'
import { clamp, smooth } from './movement'

// Full flexion of the running leg. In the frame bisecting the thigh and
// shin, linear skinning scales a point on the hinge by cos(half angle).
const cosine=Math.cos(55*Math.PI/180), sine=Math.sin(55*Math.PI/180)
const sides=['l','r'] as const
const hingeSlope=.082
const upper=.202,lower=-.236,backDepth=.032

// Reuse both hinge axes, joint slots and neutral rotations across outfits.
export function bindKnees(actor:PoseRig){
  return sides.map(side=>{
    const joint=actor.nodes.get('calf_'+side)!
    return {name:'Knee.'+side.toUpperCase(),shin:joint.index,thigh:joint.parent!.index,
      pivot:joint.inverseBind.clone().invert().getTranslation(),
      slope:side==='l'?hingeSlope:-hingeSlope,rotation:joint.rotationQuaternion,
      rest:Quaternion.FromRotationMatrix(joint.bind).normalize()}
  })
}
type Knees=ReturnType<typeof bindKnees>

/** Pose-space compensation, built on outfit/slider edits, never per frame. */
export function kneeTargets(mesh:FitMesh,positions:Float32Array,n:Float32Array,knees:Knees) {
  const out:Correction[]=[]
  if(mesh.minY>.64||mesh.maxY<.42)return out
  const {joints,weights}=mesh
  for(const {name,shin,thigh,pivot,slope} of knees){
    let target:Correction|undefined
    for(let i=0,k=0;i<positions.length;i+=3,k+=4){
      const u=positions[i+1]-pivot.y+slope*(positions[i]-pivot.x)
      if(u<=lower||u>=upper)continue
      let a=0,b=0
      for(let j=k;j<k+4;j++){
        if(joints[j]===thigh)a+=weights[j]
        if(joints[j]===shin)b+=weights[j]
      }
      // Work on the dominant leg only. The other thigh can retain a tiny
      // influence, as can the foot below a flared cuff.
      if(a+b<=.5)continue
      target??=new Correction(name,positions.length)
      // Offset in the bending plane, using the actual painted weights on
      // skin, cuffs and seams. Invert the two-bone blend so the correction
      // restores depth without sliding points along the leg.
      const v=positions[i+2]-pivot.z
      const inside=clamp((.054-v)/.126)
      const mix=inside*inside*(3-2*inside)
      const length=u>0 ? .86 : 1
      const radius=length*(.140+.080*mix)
      const gain=.32+.39*mix
      const falloff=Math.max(0,1-u*u/(radius*radius))
      // The long posterior skinning blend also flattens the lower thigh
      // and upper calf. Restore both in the bisecting plane. Each side
      // has zero displacement and slope at the crease and outer edge.
      const span=u>0 ? upper : lower
      const h=u/span,bell=4*h*(1-h)
      const rear=clamp((.008-v)/.070)
      const support=backDepth*rear*rear*(3-2*rear)
      const offset=v*gain*falloff*falloff-support*bell*bell
      const s=(a-b)*sine,inv=1/(cosine*cosine+s*s)
      const along=-s*inv*offset
      target.move(i,positions,slope*along,along,cosine*inv*offset)

      // Transport the input normal through the full-flexion surface.
      // Estimate the slope of the hinge over a wider band to
      // avoid a painted crease where the calf changes curvature. Retain
      // the original normal splits at UV boundaries and hard edges.
      const dm=-6*inside*(1-inside)/.126
      const baseU=-4*u*v*gain*falloff/(radius*radius)
      const du=baseU-8*support*bell*(1-2*h)/span
      const dv=falloff*falloff*(gain+.39*v*dm)-baseU*u*length*.080*dm/radius
        +backDepth*bell*bell*6*rear*(1-rear)/.070
      const reach=.084+.092*mix,t=(u+.004)/reach
      const ds=sine*clamp((1.2-Math.abs(t))/.4)/reach*smooth(upper,.172,u)
      const depthSlope=-ds*t*.092*dm
      const A=cosine+v*ds,B=s+v*depthSlope
      const C=du-s-u*ds,D=cosine+dv-u*depthSlope
      // Inverse transpose of the plane Jacobian, followed by the inverse
      // bone blend since the vertex shader will apply that blend again.
      const up=n[i+1]+slope*n[i],front=n[i+2]
      const y=D*up-C*front,z=A*front-B*up
      const x=(n[i]-slope*n[i+1])*(A*D-B*C)
      const vertical=(cosine*y-s*z)*inv
      const nx=x+slope*vertical,ny=vertical-slope*x,nz=(s*y+cosine*z)*inv*(1+slope*slope)
      const detail=.22*Math.sqrt(nx*nx+ny*ny+nz*nz)
      const dx=nx+detail*n[i],dy=ny+detail*n[i+1],dz=nz+detail*n[i+2]
      target.orient(i,n,dx,dy,dz)
    }
    if(target)out.push(target)
  }
  return out
}

/** Sample the grounded pose, including action transitions and live IK. */
export function kneeWeights(weights:Map<string,number>,knees:Knees){
  for(const {name,rotation,rest} of knees){
    const c=Math.abs(Quaternion.Dot(rotation,rest))
    weights.set(name,clamp(cosine*(1-c)/(Math.max(c,cosine)*(1-cosine))))
  }
}
