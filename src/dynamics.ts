import { Quaternion, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector'
import type { Controller } from './controller'
import { clamp, clipRate, smooth, duration, motions, stride as travel, type Motion, type Mixer } from './movement'
import type { PoseNode, PoseRig } from './three/motion/rig'
import { SupportMotion } from './support'

// A small browser-native XPBD solver. Rod particles live in each attachment's
// rest frame. The rig transports them with the head, chest or pelvis. Constraints
// use SI distances and compliance scaled by the square of the simulation step.
const H = 1/120
const checkpoint = 12
const RAD = Math.PI/180
const right = Vector3.Right()
const stride=11,probeRate=30
type Family = 'fall' | 'sweep' | 'fringe' | 'lock' | 'silk' | 'ribbon'

// Follow the actual two sides of the animated scalp. Build a small signed
// acceleration table from the local GLB keys once. Playback and random
// access then use exactly the same impulse, even on a skipped pose.
function rootMotion(actor:PoseRig,mixer:Mixer) {
  const fps=probeRate
  const chain=['head','neck_01','spine_03','spine_02','spine_01','pelvis'].map(n=>actor.nodes.get(n)!)
  const invHead=chain[0].computeWorldMatrix().clone().invert()
  const root=chain.at(-1)!.parent!.world
  const nape=Vector3.TransformCoordinates(new Vector3(0,1.562,-.069),invHead)
  const front=Vector3.TransformCoordinates(new Vector3(0,1.604,.130),invHead)
  const invChest=chain[2].world.clone().invert()
  const sternum=Vector3.TransformCoordinates(new Vector3(0,1.313,.131),invChest)
  // Track the mean and half-span of two rib anchors in the chest joint's
  // bind frame. Translations cancel in the span, leaving roll and twist.
  const halfSpan=Vector3.TransformNormal(new Vector3(.073,0,0),invChest)
  const chest=chain[2].world.m
  // Travel of a root relative to the shoulder, expressed in bind-space X.
  const lateral=(p:Vector3)=>chest[0]*p.x+chest[4]*p.y+chest[8]*p.z+chest[12]
  const a=Vector3.Zero(),b=Vector3.Zero(),c=Vector3.Zero(),span=Vector3.Zero()
  const ids=chain.map(j=>mixer.joints.indexOf(j))
  const tracks=new Map<Motion,Float32Array>()
  for(const name of motions){
    const clip=mixer.clips.get(name)!
    const n=Math.round(duration[name]*fps)
    const xy=new Float32Array(stride*(n+1))
    for(let i=0;i<=n;i++){
      const index=Math.round(i*clip.frames/n)
      a.copyFrom(nape);b.copyFrom(front);c.copyFrom(sternum);span.copyFrom(halfSpan)
      for(let k=0;k<chain.length;k++){
        const q=clip.spins[ids[k]][index]
        const p=k===chain.length-1?clip.position[index]:chain[k].position
        a.rotateByQuaternionToRef(q,a).addInPlace(p)
        b.rotateByQuaternionToRef(q,b).addInPlace(p)
        if(k===1){
          xy[i*stride+9]=lateral(a)
          xy[i*stride+10]=lateral(b)
        }
        if(k>=2){
          c.rotateByQuaternionToRef(q,c).addInPlace(p)
          span.rotateByQuaternionToRef(q,span)
        }
      }
      Vector3.TransformCoordinatesToRef(a,root,a)
      Vector3.TransformCoordinatesToRef(b,root,b)
      Vector3.TransformCoordinatesToRef(c,root,c)
      Vector3.TransformNormalToRef(span,root,span)
      const j=i*stride
      xy[j]=a.x;xy[j+1]=b.x;xy[j+2]=a.y;xy[j+3]=b.z
      xy[j+4]=c.x;xy[j+5]=c.y;xy[j+6]=c.z;xy[j+7]=span.y;xy[j+8]=span.z
    }
    const loop=name!=='Turn'&&name!=='Dodge'&&name!=='Stop'
    const drive=new Float32Array(xy.length)
    for(let i=0;i<=n;i++){
      const l=stride*(loop?(n+i-2)%n:Math.max(0,i-2))
      const r=stride*(loop?(i+2)%n:Math.min(n,i+2))
      for(let k=0;k<stride;k++){
        const before=xy[l+k],after=xy[r+k],j=i*stride+k
        if(k>=9){drive[j]=xy[j];continue}
        // Centred four-frame difference and drag relative to still air.
        drive[j]=clamp((2*xy[j]-before-after)*(fps*fps/4)+(k<4?(before-after)*(.75*fps):0),-16,16)
      }
    }
    tracks.set(name,drive)
  }
  return tracks
}

class Point {
  readonly p: Vector3
  readonly prev: Vector3
  readonly pred: Vector3
  readonly home: Vector3
  readonly drive = Vector3.Zero()
  lateral=0
  support=0
  drag=0
  loose=0
  crosswind=1
  tipWeight=0
  projection=0
  slide=0
  constructor(readonly origin: Vector3, readonly massInv: number) {
    this.p=origin.clone()
    this.home=origin.clone()
    this.pred=origin.clone()
    this.prev=origin.clone()
  }
}

class Constraint {
  length: number
  lambda = 0
  private alpha: number
  private delta = Vector3.Zero()
  constructor(readonly a: Point, readonly b: Point, compliance: number) {
    this.length=Vector3.Distance(a.p,b.p)
    this.alpha=compliance/(H*H)
  }
  solve() {
    const { a, b, alpha, delta }=this
    b.p.subtractToRef(a.p,delta)
    const d=delta.length()
    if (d<1e-7) return
    // XPBD: compliant increments retain the accumulated multiplier, making
    // stiffness much less sensitive to the number of projection iterations.
    const dl=(-(d-this.length)-alpha*this.lambda)/(a.massInv+b.massInv+alpha)
    this.lambda+=dl
    delta.scaleInPlace(dl/d)
    a.p.addInPlaceFromFloats(-delta.x*a.massInv,-delta.y*a.massInv,-delta.z*a.massInv)
    b.p.addInPlaceFromFloats(delta.x*b.massInv,delta.y*b.massInv,delta.z*b.massInv)
  }
}

interface Segment {
  joint: PoseNode
  parentInv: Quaternion
  restWorld: Quaternion
  restOffset: Vector3
  base: Quaternion
  swing: Quaternion
  axis: Vector3
  actual: Vector3
  nominal: Vector3
}

const minFabric = [0,0,0,0]
const baseline = [.38,.35,.18,.09]
const ribbon = [.28,.42,.30]
const support: Record<Family, number> = {
  fall: .00029, sweep: .00012, fringe: .00015, lock: .00022, ribbon: .00031, silk: .00022,
}

// Locate the broad part of the upper arm in the chest's rest frame. Read
// the fitted local rotations after the motion mix so a sleeve moving past
// the waist can only displace the lock on its own side.
function sleeveContact(model:PoseRig,sign:number,guide:Point) {
  const side=sign>0?'l':'r'
  const clavicle=model.nodes.get('clavicle_'+side)!
  const upper=model.nodes.get('upperarm_'+side)!
  const probe=model.nodes.get('lowerarm_'+side)!.position.scale(.83)
  const chest=model.nodes.get('spine_03')!.computeWorldMatrix().clone()
  const arm=Vector3.Zero(),edge=Vector3.Zero()
  // Inside edges of the two unequal locks, 38 cm below their pivots.
  const lining=new Vector3(sign>0?.154:-.142,1.20,-.068).subtractInPlace(guide.origin)
  return (alpha:number,roll:number)=>{
    probe.rotateByQuaternionToRef(upper.rotationQuaternion,arm).addInPlace(upper.position)
    arm.rotateByQuaternionToRef(clavicle.rotationQuaternion,arm).addInPlace(clavicle.position)
    Vector3.TransformCoordinatesToRef(arm,chest,arm)
    Vector3.LerpToRef(guide.prev,guide.p,alpha,edge)
    edge.addInPlace(lining)
    edge.x+=.38*roll
    return smooth(.068**2,.029**2,Vector3.DistanceSquared(arm,edge))
  }
}

class Chain {
  readonly points: Point[] = []
  readonly segments: Segment[] = []
  readonly spans: Constraint[] = []
  readonly tail: Family
  readonly fabric: boolean
  readonly tiny: boolean
  private swingOffset = Quaternion.Identity()
  private q0 = Quaternion.Identity()
  private q1 = Quaternion.Identity()
  private guideFrame = Quaternion.Identity()
  private vec = Vector3.Zero()
  private retention: number
  private readonly shear:number
  readonly lag = Vector3.Zero()
  private readonly transmit:number
  private readonly release:number
  private guideAngle=NaN
  private readonly sleeve?:ReturnType<typeof sleeveContact>
  private readonly lining?:Vector3[]

  constructor(model: PoseRig, prefix: string, readonly stream: number) {
    this.tail=prefix.split('_')[0] as Family
    this.fabric=this.tail==='ribbon'||this.tail==='silk'
    this.tiny=this.tail==='lock'||this.tail==='fringe'
    const names = []
    for (let k=0;model.nodes.has(prefix+'_'+k);++k) names.push(prefix+'_'+k)
    if (names.length<2) throw new Error('모션 체인 누락 · '+prefix)
    for (const n of names) {
      const bone=model.nodes.get(n)!
      this.points.push(new Point(bone.getAbsolutePosition().clone(),this.points.length?1:0))
    }
    const a=this.points.at(-1)!.p, b=this.points.at(-2)!.p
    this.points.push(new Point(a.add(a.subtract(b)),1.14))
    if(this.tail==='sweep') {
      // Three points on the inner face of the front ribbons, expressed as
      // offsets from the actual bind pivots of the corresponding lengths.
      this.lining=[new Vector3(.065*stream,1.347,.157),new Vector3(.057*stream,1.211,.142),
        new Vector3(.086*stream,1.180,.125)]
      this.lining.forEach((v,i)=>v.subtractInPlace(this.points[i+2].p))
    }
    for (let k=0;k<names.length;k++) {
      const joint = model.nodes.get(names[k])!
      const restWorld = Quaternion.FromRotationMatrix(joint.world.getRotationMatrix())
      const parentInv = joint.rotationQuaternion.multiply(restWorld.conjugate())
      const restOffset = this.points[k+1].p.subtract(this.points[k].p)
      this.segments.push({
        joint,parentInv,restWorld,restOffset,
        base:Quaternion.Identity(),swing:Quaternion.Identity(),
        axis:restOffset.normalizeToNew(),actual:new Vector3(),nominal:new Vector3(),
      })
      this.spans.push(new Constraint(this.points[k],this.points[k+1],.00000014))
      if (k) this.spans.push(new Constraint(this.points[k-1],this.points[k+1],this.fabric?.00017:.000105))
    }
    this.retention=Math.exp(-H*(this.tiny?13.2:this.fabric?11.5:this.tail==='fall'?10.45:11.6))
    const reaction=.88+.14*Math.cos(stream*2.46+1.03)
    const softness=support[this.tail]*reaction
    const flow=this.tail==='fall'
    this.shear=flow?(stream-3)/3:this.tail==='sweep'?stream:0
    if(flow&&Math.abs(this.shear)===1)this.sleeve=sleeveContact(model,this.shear,this.points[3])
    // Layers combed to the same silhouette have different free lengths.
    // Two serial drag modes carry a pull from the shoulder to the tip.
    // Values are seconds of travel, not animation phase offsets.
    const transit=flow?[.058,.152,.033,.162,.046,.123,.038][stream]:
      this.tiny?.017:this.fabric?0:stream>0?.046:.073
    this.transmit=transit?1-Math.exp(-2*H/transit):1
    this.release=flow?1-Math.exp(-1.35*H/transit):this.transmit
    const slip=this.fabric?0:flow?8.8+1.1*Math.cos(stream*1.35):this.tiny?1.25:8.1
    for(let k=1;k<this.points.length;k++){
      const point=this.points[k],d=k/names.length
      // A lock slides sideways more easily than it can lift off a shirt.
      // Let its free end respond later than the hair at the shoulder.
      const lag=slip*(flow?d*(.68+.32*d):d*d)
      point.loose=d*d*(3-2*d)
      point.tipWeight=point.loose**3
      point.crosswind=1/(1+.78*lag)
      point.support=softness*(.19+1.65*d*d)/(H*H)
      if(flow)point.support*=1.+.85*d
      else if(this.tail==='sweep')point.support*=1.+.64*point.loose
      point.lateral=point.support*(1+lag)
      point.projection=-1./(point.massInv+point.support)
      point.slide=-1./(point.massInv+point.lateral)
      point.drag=(.45+.55*d)*(this.tiny?.19:this.fabric?.83:1)*reaction
    }
  }

  reset() {
    this.lag.setAll(0)
    for (const v of this.points) {
      v.p.copyFrom(v.home)
      v.prev.copyFrom(v.home)
    }
  }

  // The stand-alone GLB has these same clearance poses. They prevent the
  // leading edge of the train from entering the shoe in a long running stride.
  guide(c: Controller,run=c.run,walk=c.walk) {
    const dodge = c.motion==='Dodge' ? smooth(0,.22,c.phase)*(1-smooth(.76,1,c.phase)) : 0
    const pivot = c.motion==='Turn' ? Math.sin(c.phase*Math.PI) : 0
    let angle=0
    const style=this.tail
    if (style==='silk') {
      const side=this.stream===0 || this.stream===6
      angle = (side?.665:1)*Math.min(39,walk*11+run*32+9*pivot+18*dodge)
    } else if (style==='ribbon') {
      angle = Math.min(30,walk*6+run*16+pivot*5+dodge*14+(c.motion==='Stop'?4*(1-c.phase):0))
    } else if (style==='fall') {
      angle = 1.1+walk*2+run*11+dodge*15+pivot*2.6
    } else if (style==='sweep') {
      angle=-(.6+walk*.7+run*2.1+dodge*2+pivot*1.6)
      const drive=clamp(walk+run*1.32)
      const reach=-this.stream*5.75*drive*(1.-dodge)
      Quaternion.RotationYawPitchRollToRef(this.stream*4.5*dodge*RAD,-(14.5*dodge+1.25*drive*(1.-dodge))*RAD,reach*RAD,this.guideFrame)
    }
    // The sweep frame above can change at constant pitch. Only cache the
    // nominal directions and rest lengths, which depend on pitch alone.
    if(!this.fabric) {
      if(angle===this.guideAngle)return
      this.guideAngle=angle
    }
    let sum=0
    for (let k=0;k<this.segments.length;k++) {
      const seg=this.segments[k]
      const f=style==='ribbon'?ribbon:style==='silk'?baseline:minFabric
      sum+=this.fabric ? f[k] : (k===0 ? .62 : .38/(this.segments.length-1))
      Quaternion.RotationAxisToRef(right, angle*RAD*sum,seg.base)
      seg.restOffset.rotateByQuaternionToRef(seg.base,seg.nominal)
      this.points[k].home.addToRef(seg.nominal,this.points[k+1].home)
    }
    for (const span of this.spans) {
      span.length = Vector3.Distance(span.a.home,span.b.home)
    }
  }

  step(fx: number, fz: number, time: number, side: number, lift: number, twist: number, bend?:Vector3) {
    side+=this.shear*twist
    const peel=bend?bend.z+.5*(this.shear*bend.y-Math.abs(bend.y)):0
    const flare=bend?this.shear*bend.x:0
    const wave=this.lag
    wave.x+=this.transmit*(side-wave.x)
    wave.y+=this.release*(wave.x-wave.y)
    wave.z+=this.transmit*(fx-wave.z)
    const gustWeight=bend ? .108 : .135
    const n=this.segments.length
    for (let k=1;k<=n;k++) {
      const v=this.points[k]
      const depth=k/n
      const drag = v.drag
      const gust = 1.+gustWeight*Math.sin(2.68*time+this.stream*1.7-depth*1.2)
      v.p.subtractToRef(v.prev,v.pred)
      v.prev.copyFrom(v.p)
      v.p.addInPlace(v.pred.scaleInPlace(this.retention))
      // Gravity is already present in the settled groom; external forces
      // operate on deviations from this hanging shape.
      const a=drag*gust*H*H
      const f=v.loose
      const load=side+f*(wave.x-side+f*(wave.y-wave.x))
      const x=(fx+f*(wave.z-fx))*v.crosswind+load
      v.p.addInPlaceFromFloats((x+flare*v.tipWeight)*a, (lift-.35)*drag*H*H, (fz+peel*v.tipWeight)*a)
      v.drive.setAll(0)
    }
    for (const span of this.spans) span.lambda=0
    for (let iter=0;iter<5;iter++) {
      for (let k=1;k<=n;k++) {
        const v=this.points[k]
        const alpha=v.support
        v.p.subtractToRef(v.home,this.vec)
        const scale=v.projection
        this.vec.x=(this.vec.x+v.drive.x*v.lateral)*v.slide
        this.vec.y=(this.vec.y+v.drive.y*alpha)*scale
        this.vec.z=(this.vec.z+v.drive.z*alpha)*scale
        v.drive.addInPlace(this.vec)
        v.p.addInPlace(this.vec.scaleInPlace(v.massInv))
      }
      for(const c of this.spans)c.solve()
      for(let k=1;k<=n;k++)this.contact(this.points[k],k/n)
    }
  }

  contact(v: Point, ratio: number) {
    const p=v.p, rest=v.home, r=ratio
    const limit=(this.tiny?.011:this.fabric?.056:this.tail==='fall'?.137:.083)*r
    p.x=clamp(p.x,rest.x-limit,rest.x+limit)
    p.y=clamp(p.y,rest.y-limit*.54,rest.y+limit*.54)
    const depth=this.fabric?.063:this.tiny?.011:.113
    p.z=clamp(p.z,rest.z-depth*r,rest.z+depth*r)
    if(this.tail==='fall') {
      // Project the rear guides onto the outer surface of the shoulder
      // capsule. The rear hemisphere keeps individual strips on their side.
      const dx = Math.max(0,Math.abs(p.x)-.16)
      const dy = p.y-1.389
      const disc=.127**2-dx*dx-dy*dy
      if(disc>0)p.z=Math.min(p.z,.020-Math.sqrt(disc))
      p.z=Math.min(p.z,rest.z-.0018+.036*r)
    } else if(this.tail==='sweep') {
      // A shallower upper arc follows the sternum above the fullest rib.
      // The lower boundary still catches the tips during inward motion.
      const halfHeight=p.y>1.29 ? .1035 : .117
      const chest = Math.max(0,1.-((p.y-1.29)/halfHeight)**2)
      p.z=Math.max(p.z,rest.z-.011*r,.095+.111*Math.sqrt(chest))
    } else if (this.fabric) {
      p.z=Math.min(p.z,rest.z+.005*r)
    }
  }

  sleeveRoll(walk:number,alpha?:number) {
    const weight=walk*(2-walk)
    if(alpha===undefined)return 3.25*weight*RAD
    const p=this.points[3]
    const dx=p.prev.x+alpha*(p.p.x-p.prev.x)-p.home.x
    // The fitted arm contributes the remaining roll when it passes.
    const gust=1.75*smooth(0,.028,this.shear*dx)
    return (gust+(1.65-gust)*weight)*RAD
  }

  pose(simulate: boolean,alpha:number,walk:number) {
    // Only the outside guides clear the sleeve. Release the angle over
    // the last two links so that their tips can still trail independently.
    let roll=0,pitch=0
    if(this.sleeve) {
      roll=-this.shear*this.sleeveRoll(walk,simulate?alpha:undefined)
      const touch=simulate?this.sleeve(alpha,roll):0
      roll-=this.shear*.041*touch
      pitch=.047*touch
      Quaternion.RotationYawPitchRollToRef(0,pitch,roll,this.guideFrame)
    }
    for (let i=0;i<this.segments.length;i++) {
      const s=this.segments[i]
      if (simulate) {
        // The display can run faster than the 120 Hz constraint solver.
        // Blend the endpoints before rebuilding the swing, never the state.
        const a=this.points[i],b=this.points[i+1]
        b.prev.subtractToRef(a.prev,s.actual)
        b.p.subtractToRef(a.p,this.vec)
        Vector3.LerpToRef(s.actual,this.vec,alpha,s.actual)
        s.actual.normalize()
        s.nominal.normalizeToRef(s.axis)
        Quaternion.FromUnitVectorsToRef(s.axis,s.actual,this.swingOffset)
        this.swingOffset.multiplyToRef(s.base,s.swing)
      } else s.swing.copyFrom(s.base)
      if(this.tail==='sweep'||this.sleeve) {
        if(this.sleeve&&simulate&&i>2)Quaternion.RotationYawPitchRollToRef(0,pitch,roll*(4-i)*.5,this.guideFrame)
        this.guideFrame.multiplyToRef(s.swing,this.q0)
        s.swing.copyFrom(this.q0)
      }
      if (i) {
        this.segments[i-1].swing.conjugateToRef(this.q0)
        this.q0.multiplyToRef(s.swing,this.q1)
      } else this.q1.copyFrom(s.swing)
      s.parentInv.multiplyToRef(this.q1,this.q0)
      this.q0.multiplyToRef(s.restWorld,s.joint.rotationQuaternion)
      s.joint.rotationQuaternion.normalize()
    }
  }

  // The solver constrains guide centres. The inside edge can nevertheless
  // be closer to the ribs when the whole ribbon rolls across the sternum.
  // Use the final interpolated swings, before the wardrobe's fit offsets.
  measureLining(out:Vector3) {
    let x=0,z=0,top=0,depth=Infinity,across=0
    for(let i=0;i<5;i++){
      const s=this.segments[i]
      if(i>=2){
        const p=this.lining![i-2]
        p.rotateByQuaternionToRef(s.swing,this.vec)
        const d=z+this.vec.z-p.z
        if(i===2)top=d
        else {
          depth=Math.min(depth,d)
          across+=x+this.vec.x-p.x
        }
      }
      if(i===4)break
      s.restOffset.rotateByQuaternionToRef(s.swing,this.vec)
      x+=this.vec.x-s.restOffset.x
      z+=this.vec.z-s.restOffset.z
    }
    out.set(top,depth,-.5*this.stream*across)
  }

  movement() {
    let vmax=0
    for(const v of this.points) vmax=Math.max(vmax,Vector3.DistanceSquared(v.prev,v.p))
    return Math.sqrt(vmax)/H
  }
}

// Resolve a second bending mode around the end of the heavy guide. An
// underdamped outer length keeps travelling through a change of direction.
// Store velocity and both positions for substep interpolation and seeking.
class FreeEnds {
  readonly state=Vector3.Zero()
  private readonly spring:number
  private readonly damping:number
  constructor(private tip:Point,delay:number,private limit:number){
    const omega=1.32/delay
    this.spring=H*omega*omega
    this.damping=1-1.32*H*omega
  }
  step(){
    const d=this.tip.p.x-this.tip.home.x
    const s=this.state
    s.x=this.damping*s.x+this.spring*(d-s.y)
    s.z=s.y
    s.y+=H*s.x
  }
  at(alpha:number){
    const s=this.state,t=this.tip
    const lag=s.z+alpha*(s.y-s.z)-(t.prev.x+alpha*(t.p.x-t.prev.x)-t.home.x)
    return lag/Math.sqrt(1+lag*lag/(this.limit*this.limit))
  }
}

export class Dynamics {
  private readonly chains: Chain[]=[]
  private readonly rear:Chain[]
  private readonly torque=Vector3.Zero()
  private readonly tracks:Map<Motion,Float32Array>
  private readonly back:Point
  private readonly front:Point
  private readonly support=new SupportMotion()
  readonly compliance=this.support.offset
  readonly locks=new Vector4()
  readonly freeEnds=Vector3.Zero()
  readonly sweeps=[Vector3.Zero(),Vector3.Zero()]
  private readonly leftEnds:FreeEnds
  private readonly rightEnds:FreeEnds
  private readonly backEnds:FreeEnds
  private readonly flow=Vector3.Zero()
  private readonly lastFlow=Vector3.Zero()
  private readonly fabricLoad=Vector3.Zero()
  private readonly fabricAngle=Vector3.Zero()
  private carry=0
  private runtime=0
  private turning=0
  private prevSpeed=0
  private accel=0
  private preview?:{motion:string; heading:number; wind:number; bearing:number; points:Vector3[]; frames:Float64Array[]}
  wind=0
  bearing=90
  enabled=true

  constructor(actor:PoseRig,mixer:Mixer) {
    this.tracks=rootMotion(actor,mixer)
    for (const name of actor.nodes.keys()) {
      if (!/^(fall_\d+|sweep_[lr]|fringe_[lr]|lock_[lr]|silk_\d+|ribbon)_0$/.test(name))continue
      const prefix=name.slice(0,-2)
      const tail=prefix.split('_').at(-1)!
      this.chains.push(new Chain(actor,prefix,tail==='l'?1:tail==='r'?-1:parseInt(tail)||0))
    }
    this.rear=this.chains.filter(s=>s.tail==='fall').sort((a,b)=>a.stream-b.stream)
    this.back=this.rear[3].points.at(-1)!
    this.front=this.chains.find(s=>s.tail==='sweep'&&s.stream===1)!.points.at(-1)!
    const rightTip=this.chains.find(s=>s.tail==='sweep'&&s.stream===-1)!.points.at(-1)!
    this.leftEnds=new FreeEnds(this.front,.092,.013)
    this.rightEnds=new FreeEnds(rightTip,.069,.011)
    this.backEnds=new FreeEnds(this.back,.108,.017)
  }

  // XPBD is path dependent. While scrubbing, retain adjacent particle
  // positions (including velocity) every 12 source frames of just one take.
  // The next guide() recreates home positions and the span lengths.
  restorePreview(c:Controller,frame:number) {
    this.integrate(c,0,true)
    let cache=this.preview
    if(!cache||cache.motion!==c.mode||cache.heading!==c.heading||cache.wind!==this.wind||cache.bearing!==this.bearing){
      const points=cache?.points??[...this.support.history,this.flow,this.lastFlow,this.torque,
        this.fabricLoad,this.fabricAngle,
        this.leftEnds.state,this.rightEnds.state,this.backEnds.state,
        ...this.chains.map(s=>s.lag),
        ...this.chains.flatMap(chain=>chain.points.slice(1).flatMap(p=>[p.p,p.prev]))]
      this.preview=cache={motion:c.mode,heading:c.heading,wind:this.wind,bearing:this.bearing,points,frames:[]}
    }
    const block=Math.min(cache.frames.length,Math.floor(frame/checkpoint))
    if(block){
      const data=cache.frames[block-1]
      this.carry=data[0];this.runtime=data[1];this.prevSpeed=data[2];this.turning=data[3];this.accel=data[4]
      for(let i=0;i<cache.points.length;i++)Vector3.FromArrayToRef(data,5+3*i,cache.points[i])
    }
    return block*checkpoint
  }
  stepPreview(c:Controller,frame:number) {
    // Resolve the hidden trajectory even when comparing against the fixed
    // groom. Apply the resulting joint rotations only on the requested key.
    this.integrate(c,1/clipRate,false)
    const cache=this.preview
    if(!cache||frame%checkpoint!==0||frame/checkpoint<=cache.frames.length)return
    const data=new Float64Array(5+3*cache.points.length)
    data.set([this.carry,this.runtime,this.prevSpeed,this.turning,this.accel])
    for(let i=0;i<cache.points.length;i++){
      const p=cache.points[i],k=5+3*i
      data[k]=p.x;data[k+1]=p.y;data[k+2]=p.z
    }
    cache.frames.push(data)
  }
  // Exchange momentum only between neighbours below the shoulder. Allow
  // for the inward roll before the display pose follows the moving sleeve.
  private separate(walk:number) {
    const rear=this.rear
    for(let i=1;i<rear.length;i++){
      const left=rear[i-1],right=rear[i]
      const edge=i===1?left:i===rear.length-1?right:null
      const roll=edge?edge.sleeveRoll(walk,1):0
      const top=edge?roll*(edge.points[0].p.y-edge.points[3].p.y):0
      const tip=edge?top+.5*roll*(edge.points[3].p.y-edge.points[4].p.y):0
      const n=left.segments.length
      for(let k=3;k<=n;k++){
        const a=left.points[k],b=right.points[k]
        const gap=b.p.x-a.p.x
        const distance=gap-(k===3?top:tip)
        // The wide outer folds take up more space than a central lock.
        // Farther apart, only a weak pull from crossing fibres remains.
        const pinch=(edge&&k>3 ? .032 : .020)-distance
        const opening=distance-.079
        if(pinch<=0&&opening<=0)continue
        const closing=b.prev.x-a.prev.x-gap
        const push=pinch>0?Math.max(0,.063*pinch+.235*closing)*smooth(0,.011,pinch)
          :-Math.max(0,.017*opening-.077*closing)*smooth(0,.012,opening)
        a.p.x-=push
        b.p.x+=push
        left.contact(a,k/n)
        right.contact(b,k/n)
      }
    }
  }
  private integrate(c:Controller,dt:number,snap:boolean) {
    const load=this.fabricLoad,cloth=this.fabricAngle
    if(snap){
      load.set(c.run,c.walk,0)
      cloth.set(c.run,c.walk,c.walk)
    }
    const sample=snap||this.carry+dt<H
    for(const s of this.chains) {
      if(s.tail==='fall') {
        // Include draws between ticks. Pausing must preserve the exact
        // turning or dodging pose that the viewer just saw.
        if(sample)s.guide(c,load.x,load.y)
      } else if(!s.fabric)s.guide(c)
      else if(snap||dt===0)s.guide(c,cloth.x,cloth.y)
    }
    if(snap) {
      this.carry=this.runtime=this.prevSpeed=this.turning=this.accel=0
      this.support.reset()
      this.flow.setAll(0)
      this.lastFlow.setAll(0)
      this.torque.setAll(0)
      this.leftEnds.state.setAll(0)
      this.rightEnds.state.setAll(0)
      this.backEnds.state.setAll(0)
      for (const s of this.chains) s.reset()
    }
    if(dt>0) {
      this.carry+=Math.min(.075,dt)
      const k=1.-Math.exp(-dt*19.)
      this.turning+=(clamp(c.angular,-10,10)-this.turning)*k
      this.accel+=k*(clamp((c.speed-this.prevSpeed)/dt,-30,30)-this.accel)
      this.prevSpeed=c.speed
      const a=this.bearing*RAD-c.heading
      const gust=this.wind*63.
      const input=this.tracks.get(c.motion)!
      const frame=clamp(c.phase)*(input.length/stride-1)
      const i=Math.min(frame|0,input.length/stride-2)*stride,t=frame-i/stride
      const nape=input[i]+(input[i+stride]-input[i])*t
      const face=input[i+1]+(input[i+stride+1]-input[i+1])*t
      const bounce=input[i+2]+(input[i+stride+2]-input[i+2])*t
      const pitch=input[i+3]+(input[i+stride+3]-input[i+3])*t
      const crown=input[i+9]+(input[i+stride+9]-input[i+9])*t
      const temple=input[i+10]+(input[i+stride+10]-input[i+10])*t
      // Gait phase follows distance. Slowing relative to the recorded
      // stride reduces the acceleration of the moving supports quadratically.
      const gait=c.motion==='Walk'||c.motion==='Run'?c.motion:undefined
      const rate=gait?clamp(c.speed*duration[gait]/travel[gait]):1
      const scale=rate*rate
      const accel=c.preview&&gait?0:this.accel
      const windX=Math.sin(a)*gust
      const gustX=windX+this.turning*5.8
      const frontWind=.64*windX-this.turning*3.72
      const gustZ=Math.cos(a)*gust-c.speed*4.9-this.accel*.6
      // A turn accelerates the nape and the temples in different directions.
      // Distribute the resulting shear across the loose rear lengths.
      const shear=clamp(.26*(face-nape)+.1*bounce,-2.4,2.4)
      const backSide=clamp(2.6*nape+63*crown,-6.5,6.5)+this.turning*.36
      const frontSide=clamp(2.12*face+109*temple,-7.3,7.3)-this.turning*.36
      const vertical=clamp(bounce,-8,8)
      // In the frame rotating with the shoulders the loose ends keep
      // travelling after the root brakes. The reaction reverses as the
      // torso finishes a pivot and the outside lengths clear its back.
      const pivot=clamp(c.angular,-10,10)-this.turning
      const spin=this.turning*this.turning
      const trail=this.turning*(1.24-.0038*spin)+clamp(pivot*1.95,-6,6)
      const rearLift=Math.min(29,.43*spin+.28*c.speed*c.speed)
      while(this.carry>=H) {
        this.runtime+=H
        const ax=gustX,az=gustZ
        // Sample the rib anchors at the solver clock, even on a 30 Hz draw.
        const at=frame-(this.carry-H)*probeRate*rate
        const f=at>=0?at:gait?at+input.length/stride-1:0
        const j=Math.min(f|0,input.length/stride-2)*stride,u=f-j/stride
        const twist=scale*(input[j+8]+(input[j+stride+8]-input[j+8])*u)
        this.support.step(H,
          scale*(input[j+4]+(input[j+stride+4]-input[j+4])*u),
          scale*(input[j+5]+(input[j+stride+5]-input[j+5])*u),
          scale*(input[j+6]+(input[j+stride+6]-input[j+6])*u),
          scale*(input[j+7]+(input[j+stride+7]-input[j+7])*u),
          twist,
          this.turning,pivot,c.speed,accel)
        // Distribute the clearance envelope over time so that starting
        // a sprint cannot move the entire train in a single physics step.
        load.x+=.196*(c.run-load.x)
        load.y+=.196*(c.walk-load.y)
        // Retain the previous walk weight for the interpolated sleeve.
        cloth.z=cloth.y
        cloth.x+=.196*(load.x-cloth.x)
        cloth.y+=.196*(load.y-cloth.y)
        // Resolve twist around the shoulders on the same clock as the
        // contact impulses. The outer bank flares while the inner one
        // peels off the back on braking. Leave the collar supported.
        const bend=this.torque
        const yaw=clamp(96*(crown-temple)+pivot*1.9+twist*3.9,-14,14)
        const flare=.047*spin+clamp(.35*(face-nape)+.56*bounce+1.9*twist,-3.2,3.2)
        bend.x+=.17*(flare-bend.x)
        bend.y+=.15*(yaw-bend.y)
        bend.z+=.18*(clamp(1.15*pitch,-4,4)-bend.z)
        for(const s of this.chains) {
          if(s.fabric){
            s.guide(c,cloth.x,cloth.y)
            s.step(ax,az,this.runtime,0,0,0)
          } else if(s.tail==='fall') {
            s.guide(c,load.x,load.y)
            s.step(ax,az+pitch*.82-rearLift,this.runtime,backSide+trail,vertical*.62,shear,bend)
          } else s.step(frontWind,az*.39+pitch*.24,this.runtime,frontSide,vertical*.18,vertical*.42)
        }
        this.separate(load.y)
        const a=this.front,b=this.back,w=this.flow
        this.leftEnds.step()
        this.rightEnds.step()
        this.backEnds.step()
        this.lastFlow.copyFrom(w)
        w.x+=.34*(clamp((a.p.x-a.prev.x)/H*4.4,-1,1)-w.x)
        w.y+=.34*(clamp((b.p.x-b.prev.x)/H*3.2,-1,1)-w.y)
        w.z+=.14*(this.wind-w.z)
        this.carry-=H
      }
    }
  }
  update(c:Controller,dt:number,snap=false,fitFront=false) {
    this.integrate(c,dt,snap)
    const alpha=Math.max(0,this.carry/H)
    this.support.sample(alpha)
    const cloth=this.fabricAngle
    const walk=this.enabled?cloth.z+alpha*(cloth.y-cloth.z):c.walk
    for(const s of this.chains) {
      if(!this.enabled&&(s.fabric||s.tail==='fall'))s.guide(c)
      s.pose(this.enabled,alpha,walk)
      if(fitFront&&s.tail==='sweep')s.measureLining(this.sweeps[s.stream>0?0:1])
    }
    this.freeEnds.set(this.leftEnds.at(alpha),this.rightEnds.at(alpha),this.backEnds.at(alpha))
    const a=this.lastFlow,b=this.flow
    this.locks.set(a.x+alpha*(b.x-a.x),a.y+alpha*(b.y-a.y),
      a.z+alpha*(b.z-a.z),Math.max(0,this.runtime+this.carry-H))
  }
  speed() {
    let peak=0
    for (const s of this.chains) peak=Math.max(peak,s.movement())
    return peak
  }
}
