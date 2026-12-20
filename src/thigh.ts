import { Quaternion } from '@babylonjs/core/Maths/math.vector'
import { Correction, type FitMesh } from './three/figure/response'
import type { PoseRig } from './three/motion/rig'
import { smooth, slope } from './movement'

const sides=['l','r'] as const
const key=(side:string,fold=false)=>(fold?'Fold.':'Thigh.')+side.toUpperCase()
// Displacement in the sagittal plane, in mm at 20 mm intervals along
// the thigh. The rise at the hip and the compression below it are coupled.
// A uniform cubic spline keeps the silhouette and its curvature continuous.
// Height, advance and depth are in millimetres. Each knot holds both
// components for an open stride, then both for a folded hip.
const knots:[number,number,number,number][]=[
  [0,0,0,0],
  [0,0,0,0],
  [0,0,0,0],
  [0,-1,0,1],
  [-1,-2,-1,0],
  [-1,-4,-1,-3],
  [-1,-2,0,0],
  [-2,9,0,14],
  [0,25,2,33],
  [3,36,6,49],
  [8,40,15,56],
  [14,40,23,54],
  [20,36,29,48],
  [24,28,32,38],
  [24,21,31,26],
  [21,15,27,16],
  [16,10,22,10],
  [11,6,15,6],
  [6,3,9,2],
  [2,1,3,0],
  [0,0,0,0],
  [0,0,0,0],
  [0,0,0,0],
]
const profiles=[false,true].map(fold=>({
  fold, along:knots.map(row=>row[fold?2:0]),front:knots.map(row=>row[fold?3:1])
}))
// The fitted hip and the peak of both profiles move together.
const firstKnot=.69, spacing=.02
const lower=firstKnot+spacing,upper=firstKnot+spacing*(knots.length-2)

function spline(p:number[],i:number,t:number) {
  const u=1-t
  return (p[i-1]*u*u*u+p[i]*(4-6*t*t+3*t*t*t)+p[i+1]*(4-6*u*u+3*u*u*u)+p[i+2]*t*t*t)/6000
}
function derivative(p:number[],i:number,t:number) {
  const u=1-t
  return ((p[i]-p[i-1])*u*u+(p[i+1]-p[i])*(1+2*u*t)+(p[i+2]-p[i+1])*t*t)*(.0005/spacing)
}

// Work on a single signed field across the skin, waist and garment
// panels. Fit once, then let the GPU mix the two sides after the IK pass.
export function thighTargets(mesh:FitMesh,p:Float32Array,n:Float32Array,out:Correction[],hips:number){
  if(mesh.minY>=upper||mesh.maxY<=lower||mesh.maxZ<=.003)return
  // As the waistband expands, let it take up more of the medial
  // shortening. Keep the leading contour over the moving quadriceps.
  const fit=smooth(-.16,.96,hips)
  for(const side of sides)for(const {fold,along,front} of profiles){
    // For a raised knee, move the pressure outwards before the front
    // panel turns into the waistband. Keep the seam under no shear.
    const inner=fold ? 0.052+0.017*fit : .034+.031*fit
    const peak=fold ? 0.116+0.011*fit : .108+.016*fit
    const sign=side==='l'?1:-1
    let target:Correction|undefined
    for(let i=0;i<p.length;i+=3){
      const x=p[i]*sign,y=p[i+1],z=p[i+2]
      if(x<=inner||x>=.218||y<=lower||y>=upper||z<=.003)continue
      const a=smooth(inner,peak,x),b=smooth(.218,peak,x),c=smooth(.003,.134,z)
      const s=(y-firstKnot)/spacing,j=Math.floor(s),t=s-j
      const u=spline(along,j,t),v=spline(front,j,t)
      const reach=a*b*c
      target??=new Correction(key(side,fold),p.length)
      target.move(i,p,0,u*reach,v*reach)
      // Transport each original split normal through the inverse
      // transpose of the coupled length/depth warp.
      const dx=sign*(slope(inner,peak,x)*b+a*slope(.218,peak,x))*c
      const dz=a*b*slope(.003,.134,z)
      const A=1+derivative(along,j,t)*reach,B=u*dz
      const C=derivative(front,j,t)*reach,D=1+v*dz
      const ny=D*n[i+1]-C*n[i+2],nz=A*n[i+2]-B*n[i+1]
      const nx=n[i]*(A*D-B*C)-dx*(u*ny+v*nz)
      target.orient(i,n,nx,ny,nz)
    }
    if(target)out.push(target)
  }
}

// Read flexion after IK, relative to the pelvis. Lateral steps and the
// twist of the femur must not pump the thigh as the player turns.
export function thighMotion(actor:PoseRig){
  const joints=sides.map(side=>{
    const joint=actor.nodes.get('thigh_'+side)!
    const pelvis=joint.parent!.inverseBind.clone().invert()
    return {name:key(side),fold:key(side,true),rotation:joint.rotationQuaternion,
      parent:Quaternion.FromRotationMatrix(pelvis).normalize(),
      inverse:Quaternion.FromRotationMatrix(joint.inverseBind).normalize()}
  })
  const q=Quaternion.Identity()
  return (weights:Map<string,number>)=>{
    for(const j of joints){
      j.parent.multiplyToRef(j.rotation,q)
      q.multiplyInPlace(j.inverse)
      // Track the femur axis in the pelvis sagittal plane. A bent knee
      // begins to compress the hip later than the thigh starts to rise.
      // The two fitted states blend continuously and remain seekable.
      const anterior=-2*(q.y*q.z+q.x*q.w)
      const vertical=1-2*(q.x*q.x+q.z*q.z)
      const angle=anterior>0 ? Math.atan2(anterior,vertical) : 0
      // A heel reaching into the next step already loads the front
      // fibres. Ease in the same support earlier, then blend into the
      // unmodified high-knee response before the thigh starts folding.
      const stride=smooth(.008,1.033,angle)
      const support=stride+.054*smooth(.028,.278,angle)*smooth(.78,.48,angle)
      // The longer femur meets the lower abdomen slightly earlier.
      const fold=support*smooth(1.008,1.340,angle)
      weights.set(j.name,support-fold)
      weights.set(j.fold,fold)
    }
  }
}
