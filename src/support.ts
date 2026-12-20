import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Correction, type FitMesh } from './three/figure/response'
import { clamp, smooth, slope } from './movement'
import type { Look } from './looks'

// The two supports share lateral travel. Decompose vertical and forward
// travel into their mean and half-difference. This keeps the centre seam
// continuous and needs only five texture layers for both sides together.
const modes=[
  {key:'Support.Lift',x:0,y:.008,z:-.00096,split:false},
  {key:'Support.Sway',x:.0045,y:0,z:0,split:false},
  {key:'Support.Depth',x:0,y:0,z:.004,split:false},
  {key:'Support.Roll',x:0,y:.0024,z:-.000288,split:true},
  {key:'Support.Twist',x:0,y:0,z:.0024,split:true},
] as const

export const supportFit:Record<Look,{give:number;split:number;hip?:boolean}>={
  Street:{give:.91,split:1,hip:true},
  Daily:{give:.65,split:.76},
  Nocturne:{give:.31,split:.40},
  Tide:{give:.82,split:.90,hip:true},
  Cotton:{give:.84,split:.90,hip:true},
  Mist:{give:.70,split:.77,hip:true},
  Office:{give:.55,split:.63},
  Fit:{give:.56,split:.68},
}

// Warp the fitted skin, knit, binding and all metalwork in the same bind
// coordinates. Apply the inverse-transpose Jacobian to each split normal,
// preserving crisp edges on trims, authored seams and the collar.
export function supportTargets(mesh:FitMesh,p:Float32Array,n:Float32Array,out:Correction[]){
  if(mesh.maxY<=1.197||mesh.minY>=1.428||mesh.maxZ<=.075)return
  let targets:Correction[]|undefined
  for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2],a=Math.abs(x)
    if(a>=.162||y<=1.197||y>=1.428||z<=.075)continue
    const inner=.44+.56*smooth(0,.059,a),outer=smooth(.162,.086,a)
    const below=smooth(1.197,1.272,y),above=smooth(1.428,1.314,y)
    const front=smooth(.075,.151,z)
    const area=inner*outer,span=below*above,w=area*span*front
    const gx=Math.sign(x)*(.56*slope(0,.059,a)*outer+inner*slope(.162,.086,a))*span*front
    const gy=(slope(1.197,1.272,y)*above+below*slope(1.428,1.314,y))*area*front
    const gz=area*span*slope(.075,.151,z)
    // Equal travel at the sternum, opposite offsets at the two rib anchors.
    const s=2*smooth(-.068,.068,x)-1,ds=2*slope(-.068,.068,x)
    targets??=modes.map(m=>new Correction(m.key,p.length))
    for(let k=0;k<modes.length;k++){
      const {x:dx,y:dy,z:dz,split}=modes[k]
      const f=split?s:1,weight=w*f
      const ux=split?gx*f+w*ds:gx,uy=gy*f,uz=gz*f
      targets[k].move(i,p,dx*weight,dy*weight,dz*weight)
      const d=(dx*n[i]+dy*n[i+1]+dz*n[i+2])/(1+ux*dx+uy*dy+uz*dz)
      const nx=n[i]-ux*d,ny=n[i+1]-uy*d,nz=n[i+2]-uz*d
      targets[k].orient(i,n,nx,ny,nz)
    }
  }
  if(targets)out.push(...targets)
}

class SupportOffset extends Vector3 {
  roll=0
  twist=0
}

// A differential mode stores its previous, current and velocity samples.
// The five vectors below are the complete state of the 120 Hz response.
function stepSide(s:Vector3,h:number,force:number,k:number,drag:number){
  s.x=s.y
  s.z+=h*(force-k*s.y-drag*s.z)
  s.y+=h*s.z
}
export class SupportMotion {
  readonly offset=new SupportOffset()
  private readonly center=Vector3.Zero()
  private readonly previous=Vector3.Zero()
  private readonly velocity=Vector3.Zero()
  private readonly roll=Vector3.Zero()
  private readonly twist=Vector3.Zero()
  readonly history=[this.center,this.previous,this.velocity,this.roll,this.twist]
  reset(){for(const v of this.history)v.setAll(0)}
  step(h:number,x:number,y:number,z:number,roll:number,twist:number,
       turn:number,pivot:number,speed:number,accel:number){
    // Braking carries both sides forward. Angular acceleration moves the
    // outer side farther than the inner one, changing sign on release.
    const lateral=6*limit((.62*x-.15*turn*(speed+.44)-.38*pivot)/6)
    const vertical=8*limit((.73*y-.06*accel)/8)
    const forward=6*limit((.55*z-.24*accel+.017*turn*turn)/6)
    const d=this.center,v=this.velocity
    this.previous.copyFrom(d)
    v.x+=h*(lateral-1296*d.x-40*v.x)
    // Quadratic drag damps a landing more strongly than an ordinary stride.
    v.y+=h*(vertical-900*d.y-(29+28*Math.abs(v.y))*v.y)
    v.z+=h*(forward-1521*d.z-46*v.z)
    d.addInPlaceFromFloats(h*v.x,h*v.y,h*v.z)
    // The oblique underband transfers a small part of lateral load across
    // the rib cage. Differential modes settle faster than the common lift.
    stepSide(this.roll,h,clamp(.92*roll+.17*lateral,-3,3),1156,37)
    stepSide(this.twist,h,clamp(.89*twist+.58*pivot,-4,4),1444,42)
  }
  sample(alpha:number){
    Vector3.LerpToRef(this.previous,this.center,alpha,this.offset)
    this.offset.roll=this.roll.x+alpha*(this.roll.y-this.roll.x)
    this.offset.twist=this.twist.x+alpha*(this.twist.y-this.twist.x)
  }
}

// Preserve small movements while rolling into the range limit smoothly.
// A hard clamp would visibly hold the crest during a rapid evasion.
const limit=(x:number)=>x/Math.sqrt(Math.sqrt(1+x*x*x*x))
export function supportWeights(weights:Map<string,number>,d:SupportOffset,fit:typeof supportFit[Look],
                               gain:number,inhale:number){
  const g=gain*fit.give
  weights.set(modes[0].key,g*limit((d.y+.0013*inhale)/modes[0].y))
  weights.set(modes[1].key,g*limit(d.x/modes[1].x))
  weights.set(modes[2].key,g*limit((d.z+.0029*inhale)/modes[2].z))
  weights.set(modes[3].key,g*fit.split*limit(d.roll/modes[3].y))
  weights.set(modes[4].key,g*fit.split*limit(d.twist/modes[4].z))
}
