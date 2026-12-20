import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { Controller } from './controller'
import type { PoseNode, PoseRig } from './three/motion/rig'
import { angleDelta, blendTime, clamp, dodgeRange, dodgeTravel, mix, smooth, stride, turnAmount, type Motion } from './movement'
import { looks, type Look } from './looks'

// Keep a soft knee at full reach, matching the extension reserve in the
// baked walk. Other actions retain their more forgiving extension band.
const straightLimit=.0015
const walkBand=.0019
const maxDrop=.07
const receiveTime=.066
const replantTime=.096
const transferTime=.115

// The footprint tracks the world-space ankle axis before rocker rotation.
// Its height is the lowest skinned tread above the floor.
class Footprint {
  x=0
  y=0
  z=0
  yaw=0
  set(x:number,y:number,z:number,yaw:number) {
    this.x=x; this.y=y; this.z=z; this.yaw=yaw
    return this
  }
  rest(origin:Vector3,yaw:number,side:number,travel=0,y=0) {
    // Mirror motion.rest_foot, including the lead foot's stagger and toe-out.
    const left=side>0
    const x=left ? .043 : -.081,z=(left ? .145 : -.030)-travel,angle=left ? 1.5 : -11
    const cos=Math.cos(yaw),sin=Math.sin(yaw)
    return this.set(origin.x+x*cos+z*sin,y,origin.z-x*sin+z*cos,yaw+angle*Math.PI/180)
  }
  copy(p:Footprint) {return this.set(p.x,p.y,p.z,p.yaw)}
  distance(p:Footprint) {return Math.hypot(this.x-p.x,this.z-p.z)}
  between(a:Footprint,b:Footprint,u:number) {
    return this.set(mix(a.x,b.x,u),mix(a.y,b.y,u),mix(a.z,b.z,u),a.yaw+angleDelta(a.yaw,b.yaw)*u)
  }
  step(a:Footprint,b:Footprint,u:number,lift:number) {
    // Transfer the foot horizontally while clear of the floor. Leave the
    // endpoints for rising off the tread and accepting weight on landing.
    this.between(a,b,smooth(.085,.915,u))
    this.y=mix(a.y,b.y,smooth(0,1,u))+Math.sin(Math.PI*clamp(u))**2*lift
  }
}

class Leg {
  private thigh:PoseNode
  private calf:PoseNode
  private foot:PoseNode
  private ball:PoseNode
  private footBind:Matrix
  private ballBind:Matrix
  private shoe=new Map<Look,Float32Array>()
  private heel=new Vector3()
  private pad=new Vector3()
  private footM=Matrix.Identity()
  private ballM=Matrix.Identity()
  private h=new Vector3()
  private t=new Vector3()
  private upper=new Vector3()
  private lower=new Vector3()
  private axis=new Vector3()
  private pole=new Vector3()
  private aim=new Vector3()
  private shift=new Vector3()
  private twist=0
  private reach:number
  private q=Quaternion.Identity()
  private upperRot=Quaternion.Identity()
  private lowerRot=Quaternion.Identity()
  private roll=0
  liftPhase=.574
  endTime=-1
  endSpan=0
  swinging=false
  startArc=new Footprint()
  private swivel=0
  private relief=0
  private rocker=Quaternion.Identity()
  private neutralFoot=Quaternion.Identity()
  private neutralBall=Quaternion.Identity()
  heelRise=0
  readonly raw=new Footprint()
  readonly last=new Footprint()
  readonly start=new Footprint()
  readonly anchor=new Footprint()
  readonly goal=new Footprint()
  readonly target=new Footprint()
  readonly offset=new Footprint()
  releasePhase=0
  redirect=false
  locked=false
  liftTime=-1
  constructor(actor:PoseRig,readonly side:number) {
    const name=side>0 ? '_l' : '_r'
    this.thigh=actor.nodes.get('thigh'+name)!
    this.calf=actor.nodes.get('calf'+name)!
    this.foot=actor.nodes.get('foot'+name)!
    this.ball=actor.nodes.get('ball'+name)!
    this.reach=this.calf.position.length()+this.foot.position.length()-straightLimit-walkBand
    this.footBind=this.foot.inverseBind
    this.ballBind=this.ball.inverseBind
    const footRest=this.footBind.clone().invert(),ballRest=this.ballBind.clone().invert()
    const ankle=footRest.getTranslation()
    footRest.decompose(undefined,this.neutralFoot)
    ballRest.multiply(this.footBind).decompose(undefined,this.neutralBall)
    this.heel.set(ankle.x,0,ankle.z-.045)
    this.pad.set(ballRest.getTranslation().x,0,ankle.z+.161)
    for(const look of looks)this.shoe.set(look,actor.tread(look,side,this.ball.index))
  }
  // A new clip already starts with the last corrected pose from the
  // mixer. Reset its old IK offsets before computing the next bend.
  resetSupport(){
    this.heelRise=this.swivel=this.relief=0
  }
  get socket(){return this.thigh.absolutePosition}

  // Blend the ankle into the clearance estimate when the shoe is pitched.
  offsetAnkle(yaw:number) {
    const p=this.foot.absolutePosition
    const dir=yaw-angleDelta(this.raw.yaw,this.target.yaw)
    return ((p.x-this.raw.x)*Math.cos(dir)-(p.z-this.raw.z)*Math.sin(dir))*.66
  }

  // Inner edge of the tread, projected onto the cross-foot direction.
  edge(x:number,z:number) {
    const yaw=clamp(angleDelta(this.raw.yaw,this.target.yaw),-Math.PI*.5,Math.PI*.5)
    const cs=Math.cos(yaw),sn=Math.sin(yaw)
    const a=x*cs-z*sn,b=x*sn+z*cs
    const heel=(this.h.x-this.raw.x)*a+(this.h.z-this.raw.z)*b
    const toe=(this.t.x-this.raw.x)*a+(this.t.z-this.raw.z)*b
    return this.side>0 ? Math.min(heel,toe) : Math.max(heel,toe)
  }
  // Ease a steep toe-off during a short transfer, preserving the toe bend
  // while it supports weight. Re-evaluate the tread under the new pitch.
  level(look:Look,weight:number) {
    const rise=this.h.y-this.t.y
    weight*=.48*smooth(.04,.157,rise)*(.17+.83*smooth(.001,.022,this.target.y))
    if(weight<.001)return
    const q=this.q,f=this.foot.rotationQuaternion,b=this.ball.rotationQuaternion
    Quaternion.RotationYawPitchRollToRef(this.raw.yaw,0,0,q)
    q.multiplyToRef(this.neutralFoot,this.upperRot)
    this.calf.absoluteRotationQuaternion.conjugateToRef(q)
    q.multiplyToRef(this.upperRot,this.lowerRot)
    Quaternion.SlerpToRef(f,this.lowerRot,weight,f)
    Quaternion.SlerpToRef(b,this.neutralBall,weight,b)
    this.sample(look,false)
  }
  sample(look:Look,resetTarget=true) {
    this.ballBind.multiplyToRef(this.ball.computeWorldMatrix(),this.ballM)
    this.footBind.multiplyToRef(this.foot.world,this.footM)
    Vector3.TransformCoordinatesToRef(this.heel,this.footM,this.h)
    Vector3.TransformCoordinatesToRef(this.pad,this.ballM,this.t)
    const f=this.footM.m
    const yaw=Math.atan2(-f[2],f[0]), cos=Math.cos(yaw),sin=Math.sin(yaw)
    const span=this.pad.x-this.heel.x
    // Match Foot.transform in the authoring rig: heel rocker, flat, toe pad.
    const k=this.roll=smooth(-.003,.003,this.h.y-this.t.y)
    const x=mix(this.h.x+.045*sin,this.t.x-.161*sin-span*cos,k)
    const z=mix(this.h.z+.045*cos,this.t.z-.161*cos+span*sin,k)
    this.raw.set(x,this.soleHeight(look),z,yaw)
    if(resetTarget)this.target.copy(this.raw)
  }
  // Only the rear section pivots. Vertices through the arch have both
  // influences, so evaluate the new support plane with that same blend.
  private soleHeight(look:Look,pivot?:Vector3,dc=0,ds=0) {
    const f=this.footM.m,b=this.ballM.m,p=this.shoe.get(look)!
    if(!p.length)return Math.min(this.h.y,this.t.y)
    let fx=f[1],fy=f[5],fz=f[9],fw=f[13]
    if(pivot) {
      const x=-ds*Math.sin(this.raw.yaw),z=-ds*Math.cos(this.raw.yaw)
      fx+=x*f[0]+dc*f[1]+z*f[2]
      fy+=x*f[4]+dc*f[5]+z*f[6]
      fz+=x*f[8]+dc*f[9]+z*f[10]
      fw+=x*(f[12]-pivot.x)+dc*(f[13]-pivot.y)+z*(f[14]-pivot.z)
    }
    let low=Infinity
    for(let i=0;i<p.length;i+=4) {
      const x=p[i],y=p[i+1],z=p[i+2]
      const a=fx*x+fy*y+fz*z+fw,h=b[1]*x+b[5]*y+b[9]*z+b[13]
      low=Math.min(low,a+(h-a)*p[i+3])
    }
    return low
  }
  plan(walk:boolean,dxBody:number,dzBody:number) {
    const {raw,target}=this
    target.y=Math.max(0,target.y)
    const twist=angleDelta(raw.yaw,target.yaw)
    // The hip and boot share a walking pivot. Allow a quarter turn plus
    // a small tolerance for the sampled motion before swivelling the pad.
    const limit=walk ? Math.PI*.5+.01 : .83
    const da=clamp(twist,-limit,limit)
    if(twist!==da) {
      // On a tight turn allow the boot to swivel around the weight-bearing
      // pad, rather than spinning its toe around the ankle.
      const sx=(this.pad.x-this.heel.x)*this.roll
      const sz=mix(-.045,.161,this.roll)
      const dc=Math.cos(target.yaw)-Math.cos(raw.yaw+da)
      const ds=Math.sin(target.yaw)-Math.sin(raw.yaw+da)
      target.x+=sx*dc+sz*ds
      target.z+=sz*dc-sx*ds
    }
    const ankle=this.foot.absolutePosition
    const cos=Math.cos(da),sin=Math.sin(da)
    const x=ankle.x-raw.x,z=ankle.z-raw.z
    const dx=target.x-raw.x+x*(cos-1)+z*sin, dz=target.z-raw.z+z*(cos-1)-x*sin
    this.shift.set(dx-dxBody,target.y-raw.y,dz-dzBody)
    this.twist=da
    this.last.set(target.x,target.y,target.z,raw.yaw+da)
  }
  // Settle the pelvis only as far as needed to reach a loaded foot. A
  // straight leg otherwise shortens the IK target and lifts the tread.
  // A turning heel can arrive at full extension. Begin settling over
  // the last few centimetres of its approach instead of dropping on impact.
  supportDrop(approach:boolean,landing=false,reserve=0) {
    if(this.target.y>(landing ? .044 : approach ? .036 : reserve ? .032 : .001))return 0
    const {shift}=this
    const reach=this.reach-reserve
    const hip=this.thigh.absolutePosition, ankle=this.foot.absolutePosition
    const x=ankle.x+shift.x-hip.x, z=ankle.z+shift.z-hip.z
    // For a descending step use the projected ground endpoint. Avoid
    // waiting for the last millimetre to settle an extended limb.
    const floor=landing ? this.target.y : 0
    const gap=hip.y-ankle.y-shift.y+floor-Math.sqrt(Math.max(0,reach*reach-x*x-z*z))
    const margin=.00035
    const low=Math.max(0,gap)+Math.max(0,margin-Math.abs(gap))**2/(4*margin)
    if(landing)return low*smooth(.044,.004,this.target.y)
    if(reserve&&this.target.y>.001)return low*smooth(.032,.004,this.target.y)
    return approach ? (low+.35*this.target.y)*smooth(.036,.009,this.target.y) : low
  }
  // Roll around the metatarsal joint only when the pelvis has reached
  // its travel limit and the other sole is still in the air. Recover
  // as the other foot accepts weight, keeping the toe pad stationary.
  private extend(drop:number,dt:number,air:number,look:Look) {
    if(!this.heelRise&&(drop<maxDrop||air<.0005))return false
    const {foot,ball,shift,raw}=this
    const ankle=foot.absolutePosition,toe=ball.absolutePosition,hip=this.thigh.absolutePosition
    const c=Math.cos(this.last.yaw),s=Math.sin(this.last.yaw)
    const d=(ankle.x-toe.x)*Math.sin(raw.yaw)+(ankle.z-toe.z)*Math.cos(raw.yaw)
    const h=ankle.y-toe.y
    let t=0
    if(air>.0005&&this.target.y<.001&&this.roll>.41) {
      const x=ankle.x+shift.x-hip.x,y=ankle.y+shift.y+drop-hip.y,z=ankle.z+shift.z-hip.z
      const excess=x*x+y*y+z*z-this.reach*this.reach
      if(excess>0) {
        // Solve |hip - ankle(pitch)| = reach using tan(pitch / 2).
        // Take the smaller forward roll and limit it to about 13 degrees.
        const f=x*s+z*c-d, v=y-h
        const a=f*d+v*h,b=v*d-f*h
        if(b>0) {
          const disc=4*b*b-excess*(excess-4*a)
          t=Math.min(.115,excess/(2*b+Math.sqrt(Math.max(0,disc))))
        }
      }
    }
    t*=smooth(0,.003,air)
    if(t>this.heelRise)t=mix(this.heelRise,t,dt/(dt+.006))
    else if(t<this.heelRise)t=Math.max(t,this.heelRise*Math.exp(-dt/(air<.003 ? .025 : .045)))
    this.heelRise=t<.00012 ? 0 : t
    if(!this.heelRise)return false
    const unit=1/Math.sqrt(1+t*t), q=t*unit
    this.rocker.set(c*q,0,-s*q,unit)
    const dc=-2*q*q, ds=2*q*unit
    const lead=d*dc+h*ds
    shift.x+=s*lead
    shift.y+=h*dc-d*ds+raw.y-this.soleHeight(look,toe,dc,ds)
    shift.z+=c*lead
    return true
  }
  // Two-bone solve in the current knee plane. Maintain the authored
  // foot pitch unless a loaded leg needs a little extra heel lift.
  solve(drop:number,walk:boolean,bias:number,dt:number,air:number,look:Look,lane:Vector3,motion:Motion,lateral:Vector3,bendGuide:number,inset:number) {
    const roll=walk&&this.extend(drop,dt,air,look)
    const {upper,lower,axis,pole,aim,q,shift,twist:da}=this
    const dx=shift.x,dy=shift.y+drop,dz=shift.z
    if(dx*dx+dy*dy+dz*dz+da*da+bias*bias<1e-11){this.swivel=this.relief=0;return}
    const hip=this.thigh.absolutePosition, knee=this.calf.absolutePosition, ankle=this.foot.absolutePosition
    knee.subtractToRef(hip,upper)
    ankle.subtractToRef(knee,lower)
    const a=upper.length(),b=lower.length()
    ankle.subtractToRef(hip,axis).normalize()
    axis.scaleToRef(-Vector3.Dot(upper,axis),pole).addInPlace(upper).normalize()
    aim.set(ankle.x+dx-hip.x,ankle.y+dy-hip.y,ankle.z+dz-hip.z)
    // Soften the last few millimetres of extension rather than snapping to
    // a straight knee. A foot out of reach yields before the knee inverts.
    const limit=a+b-straightLimit
    const length=aim.length()
    // Give an airborne leg more extension reserve on a quick reversal.
    // Keep the original contact band throughout the loaded part.
    let band=walk ? walkBand+.016*smooth(.003,.019,this.target.y) : .004
    const sprint=motion==='Run'
    // As a stop settles into a standing pose, a few micrometres of
    // vertical tread correction must not add the full extension allowance.
    // Keep the authored landing response on the pivot and dodge.
    if(!walk&&!sprint&&motion!=='Turn'&&motion!=='Dodge'&&!dx&&!dz&&!da&&!bias)
      band=Math.min(band,Math.abs(dy))
    if(sprint&&length>limit-.044){
      // A sharp cut may put the old support beyond reach. Include the
      // height lost to extension so the knee eases back into the swing.
      const height=this.target.y+.8*Math.max(0,length-limit)
      if(height>.003)band+=.04*clamp((height-.003)/.015)*smooth(.045*.045,.125*.125,dx*dx+dz*dz)
    }
    if(length>limit-band) {
      const reach=limit-band/(1+(length-limit+band)/band)
      aim.scaleInPlace(reach/length)
      this.last.x+=hip.x+aim.x-ankle.x-dx
      this.last.z+=hip.z+aim.z-ankle.z-dz
      this.last.y+=hip.y+aim.y-ankle.y-dy
    }
    const d=aim.length()
    aim.scaleToRef(1/d,axis)
    axis.scaleToRef(-Vector3.Dot(pole,axis),this.h).addInPlace(pole).normalize()
    const along=(a*a+d*d-b*b)/(2*d)
    const bend=Math.sqrt(Math.max(0,a*a-along*along))
    let yaw=-(walk ? mix(.48,.23,bendGuide) : .48)*da-bias*this.side
    // Revolve the knee about the hip-to-ankle axis. Its lateral position
    // on that circle is a sine wave. A damped first derivative steers the
    // bend back under the hip without changing the planted sole.
    if(lane.y>0){
      const x=lane.x*this.side,z=lane.z*this.side
      const center=(axis.x*x+axis.z*z)*along
      const offset=(this.h.x*x+this.h.z*z)*bend
      const tangent=((axis.y*this.h.z-axis.z*this.h.y)*x+(axis.x*this.h.y-axis.y*this.h.x)*z)*bend
      const co=Math.cos(yaw),sn=Math.sin(yaw)
      const reach=center+offset*co+tangent*sn
      const slope=tangent*co-offset*sn
      // The dress has rigid thigh guards directly inside the hip.
      const rim=look==='Nocturne' ? .032 : 0
      const trim=(clamp(reach,.019+rim,.031+rim)-reach)*slope/(slope*slope+.000625)
      const goal=clamp(trim,-.72,.72)*lane.y
      this.swivel+=clamp(goal-this.swivel,-7.5*dt,7.5*dt)
      yaw+=this.swivel-(rim ? .046*this.side*lane.y : 0)
    }else this.swivel=0
    // A blended knee can fall inside the pelvis even when the shoes
    // clear one another. Correct only the inward part in hip space.
    if(lateral.y){
      const x=lateral.x*this.side,z=lateral.z*this.side
      const center=(axis.x*x+axis.z*z)*along
      const offset=(this.h.x*x+this.h.z*z)*bend
      const tangent=((axis.y*this.h.z-axis.z*this.h.y)*x+(axis.x*this.h.y-axis.y*this.h.x)*z)*bend
      const co=Math.cos(yaw),sn=Math.sin(yaw)
      const reach=center+offset*co+tangent*sn
      const slope=tangent*co-offset*sn
      const trim=Math.max(0,-inset-reach)*slope/(slope*slope+.059**2)
      // A sprint or crossing pivot has less time to clear the loaded leg.
      const urgent=sprint||lane.y>0
      const limit=urgent ? .56 : .45
      const goal=clamp(trim,-limit,limit)*lateral.y
      this.relief=mix(this.relief,goal,1-Math.exp(-dt/(urgent ? .015 : .023)))
      yaw+=this.relief*lateral.y
    }else this.relief=0
    axis.scaleInPlace(along).addInPlace(this.h.scaleInPlace(bend))
    aim.subtractInPlace(axis)
    Quaternion.FromUnitVectorsToRef(upper.normalize(),axis.normalize(),q)
    q.multiplyToRef(this.thigh.absoluteRotationQuaternion,this.upperRot)
    Quaternion.FromUnitVectorsToRef(lower.normalize(),aim.normalize(),q)
    q.multiplyToRef(this.calf.absoluteRotationQuaternion,this.lowerRot)
    if(((walk||sprint)&&Math.abs(da)>.0001)||bias>0||this.swivel!==0||this.relief!==0) {
      // Swivel both bones about the hip-ankle axis. The planted boot and
      // knee bend stay fixed as the hip takes part of the steering yaw.
      ankle.subtractToRef(hip,axis).addInPlace(shift)
      axis.y+=drop
      Quaternion.RotationAxisToRef(axis,yaw,q)
      q.multiplyToRef(this.upperRot,this.upperRot)
      q.multiplyToRef(this.lowerRot,this.lowerRot)
      // During a turn the tibia can follow part of the boot rotation
      // about its own long axis. Neither joint centre moves.
      const follow=.285*Math.tanh((.26/.285)*(.52*da-this.side*bias))
      this.foot.position.applyRotationQuaternionToRef(this.lowerRot,axis)
      Quaternion.RotationAxisToRef(axis,-follow,q)
      q.multiplyToRef(this.lowerRot,this.lowerRot)
    }
    const hipParent=this.thigh.parent!
    hipParent.absoluteRotationQuaternion.conjugateToRef(q).multiplyToRef(this.upperRot,this.thigh.rotationQuaternion).normalize()
    this.upperRot.conjugateToRef(q).multiplyToRef(this.lowerRot,this.calf.rotationQuaternion).normalize()
    Quaternion.RotationYawPitchRollToRef(da,0,0,q)
    q.multiplyToRef(this.foot.absoluteRotationQuaternion,this.upperRot)
    if(roll) {
      // Counter-rotate the toe so its absolute pose stays on the floor.
      q.multiplyToRef(this.ball.absoluteRotationQuaternion,q)
      this.rocker.multiplyToRef(this.upperRot,this.upperRot)
      this.upperRot.conjugateToRef(this.rocker).multiplyToRef(q,this.ball.rotationQuaternion).normalize()
    }
    this.lowerRot.conjugateToRef(q).multiplyToRef(this.upperRot,this.foot.rotationQuaternion).normalize()
  }
}

const gait=(m?:Motion)=>m==='Walk'||m==='Run'

// Position of the flat boot at heel strike. Same axes, stance width and
// travel per cycle as motion.step, including the half-period shift at right.
function strike(out:Footprint,c:Controller,yaw:number,p:number,side:number) {
  const run=c.motion==='Run'
  const x=side*(run ? .033 : .024),z=(run ? .312 : .333)-p*stride[run ? 'Run' : 'Walk']
  const sin=Math.sin(yaw),cos=Math.cos(yaw)
  return out.set(c.position.x+x*cos+z*sin,0,c.position.z-x*sin+z*cos,yaw+side*(run ? 1.0 : 1.8)*Math.PI/180)
}

type Contact = Readonly<Pick<Footprint, 'x'|'y'|'z'|'yaw'>>

// Update once per displayed pose after Mixer.apply, with the same scaled
// delta, even when the controller has advanced in several smaller steps.
export class Grounding {
  private legs:Leg[]
  private pelvis:PoseNode
  private up:Vector3
  private drop=0
  private previous?:Motion
  private age=Infinity
  private requestedYaw=0
  private lastTurn=0
  private changedAt=-1
  private cutPeriod=0
  private pathCenter=new Vector3()
  private pathYaw=0
  private cutWeight=0
  private collect=false
  private kneeOpening=0
  private readonly landingStep=new Footprint()
  private gather=false
  private precedingWeight=0
  private cutStart=-1
  private anticipating=false
  private firstStep=false
  private leavingTurn=false
  private departure=0
  private runSwing=0
  private turn=0
  private drift=0
  private bendGuide=0
  private steady=0
  private levelWalk=false
  private receiving=false
  private stopping=false
  private blocked=false
  private landing=new Vector3()
  private support=1
  turning=0
  private armRelease=0
  private leanX=0
  private leanZ=0
  private side:Vector3
  private forward:Vector3
  // x/z are the lateral unit axis, y is the influence of the knee guide.
  private lane=new Vector3()
  private lateral=new Vector3()
  private leadAge=0
  private stopLanding=0
  private restartWidth=0
  private orbiting=false
  private lastOrbit=0
  private arcRate=0
  private pan=0
  private level=0
  private lead=0
  private stepTime=0
  private interval=transferTime
  private sweep=0
  private lastSteer=0
  private planted=new Footprint()
  private toeOff=new Footprint()
  private receive=new Footprint()
  private direction=0
  private circle=0
  private orient=Quaternion.Identity()

  constructor(private actor:PoseRig) {
    this.legs=[new Leg(actor,1),new Leg(actor,-1)]
    this.pelvis=actor.nodes.get('pelvis')!
    const root=this.pelvis.parent!
    const inverse=root.computeWorldMatrix().clone().invert()
    this.up=Vector3.TransformNormal(Vector3.Up(),inverse)
    this.side=Vector3.TransformNormal(Vector3.Right(),inverse)
    this.forward=Vector3.TransformNormal(Vector3.Forward(),inverse)
  }
  get left():Contact {return this.legs[0].last}
  get right():Contact {return this.legs[1].last}
  // A left-right cut can reverse twice before the trailing foot lifts.
  // Track the path through the cuts so the next landing stays in reach on
  // either heading. Short taps leave the authored stride unchanged.
  private trackHeading(c:Controller,dt:number,snap:boolean) {
    if(!snap&&c.motion===this.previous&&c.motion!=='Walk')return
    this.collect=!snap&&c.motion==='Stop'&&this.cutWeight>.15
    if(snap||c.motion!=='Walk'||this.previous!=='Walk') {
      this.requestedYaw=this.pathYaw=c.desiredHeading
      this.lastTurn=this.cutWeight=0
      this.changedAt=this.cutStart=-1
      this.anticipating=false
      this.cutPeriod=this.precedingWeight=0
      this.pathCenter.copyFrom(c.position)
      return
    }
    Vector3.LerpToRef(this.pathCenter,c.position,1-Math.exp(-dt/.25),this.pathCenter)
    // Releasing movement collapses desiredHeading to the current yaw.
    // Hold the intended landing direction through the braking step.
    const d=c.braking ? 0 : angleDelta(this.requestedYaw,c.desiredHeading)
    if(Math.abs(d)>.35) {
      if(Math.abs(d)>=2.35){
        this.cutWeight=0;this.cutStart=-1;this.anticipating=false
      }
      const elapsed=c.time-this.changedAt
      this.cutPeriod=0
      // A sampled turn interval can round past the cadence window.
      if(d*this.lastTurn<0&&Math.abs(d)>1.05&&Math.abs(d)<2.35&&elapsed>.105&&elapsed<.61+.5*dt) {
        if(this.cutStart<0||this.anticipating) {
          this.precedingWeight=this.cutWeight
          this.cutStart=c.time-dt
        }
        this.cutPeriod=this.anticipating ? 0 : elapsed
        this.pathYaw=this.requestedYaw+.5*d
        this.anticipating=false
      } else if(Math.abs(d)>.61&&Math.abs(d)<1.01&&elapsed>.55) {
        this.pathYaw=this.requestedYaw
        this.anticipating=true
        this.cutStart=c.time-dt
      } else if(this.anticipating&&elapsed<=.105&&Math.abs(d)>1.05) {
        // A second command arrived before the first yaw had settled.
        this.cutStart=c.time-dt
      } else {
        this.cutStart=-1
        // Continuing around a corner confirms this is a curve, even if
        // the diagonal key combination lasted longer than the overlap.
        if(this.anticipating&&(elapsed<=.105||d*this.lastTurn>0)){
          this.cutWeight=0
          this.anticipating=false
        }
      }
      this.changedAt=c.time
      this.requestedYaw=c.desiredHeading
      this.lastTurn=d
    } else if(d!==0) {
      // Track camera drift between cuts without counting it as a new step.
      this.pathYaw+=d
      this.requestedYaw=c.desiredHeading
    }
    if(c.time-this.changedAt>.65) {
      this.cutStart=-1
      this.anticipating=false
    }
    const age=c.time-this.cutStart
    if(this.cutStart<0)this.cutWeight=Math.max(0,this.cutWeight-dt/.21)
    else if(this.anticipating) {
      // Keep some steering in the second half of a step, in case the next
      // change of direction arrives just after the heel touches down.
      this.cutWeight=smooth(.042,.161,age)*mix(.46,1,smooth(.23,.16,age))*smooth(.635,.5,age)
    } else this.cutWeight=Math.max(smooth(0,.115,age),this.precedingWeight*smooth(.09,.01,age))
  }
  // Steer the free foot towards the path in the latter part of its swing.
  // Shorten the first inside step and allow space for the passing knee.
  // The same target becomes a world-space anchor at heel strike.
  private guideLanding(leg:Leg,c:Controller,p:number,dt:number) {
    if(p<.700||(!this.anticipating&&this.cutWeight<=0))return
    // Blend predictive steering back in after the stance has changed.
    const guide=this.leadAge ? smooth(.102,.004,this.leadAge) : 1
    const co=Math.cos(this.pathYaw),si=Math.sin(this.pathYaw)
    const dx=leg.raw.x-c.position.x,dz=leg.raw.z-c.position.z
    const x=dx*Math.cos(c.heading)-dz*Math.sin(c.heading)
    const z=dx*Math.sin(c.heading)+dz*Math.cos(c.heading)
    const center=(this.pathCenter.x-c.position.x)*co-(this.pathCenter.z-c.position.z)*si
    const turn=angleDelta(this.pathYaw,c.heading)
    const inside=leg.side*turn
    const first=(this.anticipating ? 1 : 1-smooth(.18,.41,c.time-this.cutStart))*smooth(-.2,.46,inside)
    let d=center+x+leg.side*(.098+first*.075)
    const len=z*(.89-first*.22)
    // Estimate the time from heel strike to the next change in direction.
    // On a longer interval, let the inside boot follow the new heading and
    // clear the trailing knee while weight transfers.
    const age=c.time-this.changedAt
    const room=this.cutPeriod-age-(1-p)
    // Keep a long outside step within reach at toe-off. Adjust the
    // airborne target only, never the supporting foot's world anchor.
    const requested=leg.side*angleDelta(this.pathYaw,this.requestedYaw)
    if(!this.anticipating&&requested<-.2) {
      const outside=smooth(0,.065,age)*smooth(.45,.28,age)*smooth(.2,.68,-requested)
      const reserve=.075*smooth(.23,.38,room)*smooth(.20,.015,age)
      const shift=clamp(leg.side*d-.04+reserve+.066*smooth(.20,.08,age)+.055*smooth(.43,.54,this.cutPeriod),0,.145)
      d-=leg.side*shift*outside*(this.cutPeriod>0 ? smooth(.18,.365,room) : 1)
    }
    const direct=smooth(.12,.20+.06*smooth(.27,.33,age),room)*smooth(.018,.087,age)*smooth(.01,.47,inside)
    // Transfer the anticipatory swing continuously into the paired turn.
    // Jumping to the longer swing here can move a heel an entire stride.
    const ease=this.anticipating ? 1 : this.precedingWeight*smooth(.092,0,c.time-this.cutStart)
    const swing=smooth(.7+.15*ease,.958,p)
    const w=guide*(1-direct)*this.cutWeight*swing*(1-.49*ease*(1-first))
    const yaw=leg.raw.yaw+angleDelta(c.heading,this.pathYaw)
    const {target}=leg
    target.x=mix(target.x,c.position.x+d*co+len*si,w)
    target.z=mix(target.z,c.position.z-d*si+len*co,w)
    if(room>.245) {
      const opening=smooth(.1,.55,requested)
      const reach=guide*.055*smooth(.245,.35,room)*smooth(0,.07,age)*smooth(.16,.09,age)*opening
      target.x+=reach*(leg.side*co-si)
      target.z-=reach*(leg.side*si+co)
    }
    // During the first cut, the next heading is still unknown. Let the
    // boot lead the turn without committing its full lateral travel.
    if(this.anticipating&&age<.24) {
      const strength=guide*.94*smooth(0,.65,Math.abs(turn))*smooth(.24,.12,age)*smooth(.81,.981,p)
      const edge=.07*leg.side+.096*Math.sin(turn)
      target.x=mix(target.x,c.position.x+edge*co+.305*si,strength)
      target.z=mix(target.z,c.position.z-edge*si+.305*co,strength)
    }
    // Preserve part of the incoming arc if a reversal arrives just
    // before contact. A planted footprint never goes through this path.
    if(!this.anticipating&&age<.032) {
      const carry=guide*smooth(.032,0,age+dt)*smooth(.78,.92,p)*this.cutWeight
      target.x=mix(target.x,leg.last.x,carry)
      target.z=mix(target.z,leg.last.z,carry)
    }
    target.yaw+=Math.max(w,guide*.34*direct,this.anticipating ? guide*.34*swing*smooth(.61,.44,age) : 0)*angleDelta(target.yaw,yaw)
  }
  private begin(c:Controller) {
    const m=c.motion
    // While the wall stop is still gathering, take off from the actual
    // supporting foot. A cancelled turn may return directly to the wall.
    const launch=this.blocked&&m==='Run'&&this.age<.485
    const returnToWall=m==='Idle'&&this.previous==='Turn'&&!c.preview&&!c.braking
    const yaw=m==='Dodge' ? c.dodgeLanding(this.landing) : returnToWall ? c.desiredHeading : c.heading
    const travel=m==='Dodge' ? dodgeTravel(c.phase) : 0
    this.age=0
    // Mixer captured the outgoing pose after IK. Applying the same
    // pelvis and knee corrections again would double them at the cut.
    this.drop=this.kneeOpening=0
    this.firstStep=!launch&&gait(m)&&!gait(this.previous)&&c.phase<.13
    this.leavingTurn=this.firstStep&&this.previous==='Turn'
    this.receiving=m==='Walk'&&!c.braking&&this.previous==='Run'
    this.stopping=m==='Walk'&&c.braking&&this.previous==='Run'
    this.blocked=returnToWall||m==='Idle'&&gait(this.previous)
    this.turn=angleDelta(this.departure,c.desiredHeading)
    if(Math.abs(this.turn)>Math.PI-.001&&c.angular)this.turn=Math.sign(c.angular)*Math.PI
    for(const leg of this.legs) {
      leg.resetSupport()
      leg.start.copy(leg.last)
      leg.locked=false
      leg.liftTime=-1
      leg.releasePhase=0
      leg.redirect=false
      leg.offset.set(0,0,0,0)
      leg.goal.rest(c.position,yaw,leg.side,travel)
      leg.anchor.copy(leg.start)
      leg.anchor.y=0
    }
    const [l,r]=this.legs
    // A stop partway through a turn can leave the trailing foot across
    // the new line. Give the next step space to pass it.
    this.stopLanding=this.firstStep&&this.previous==='Stop'&&m==='Walk'&&l.start.y<.003
      ? .04*smooth(.018,.085,r.start.y) : 0
    this.restartWidth=0
    if(this.firstStep&&this.orbiting&&this.previous==='Stop'&&m==='Walk'){
      const side=(r.anchor.x-c.position.x)*Math.cos(yaw)-(r.anchor.z-c.position.z)*Math.sin(yaw)
      this.restartWidth=clamp(.146+side,0,.122)
    }
    // During a sprint release the trailing toe is still low, but the
    // remaining advance puts it out of reach. Land on the receiver.
    const settle=launch ? 0 : this.stopping ? .28 : .074
    this.support=l.start.y+settle*l.start.distance(l.goal)<r.start.y+settle*r.start.distance(r.goal) ? 1 : -1
    if(launch)(this.support>0 ? r : l).liftTime=c.time
    if(m==='Stop'||this.stopping||this.blocked) {
      const leg=this.support>0 ? l : r
      // Bring the leading boot in range as it lands after a braking stride.
      const d=leg.start.distance(leg.goal)
      if(leg.start.y>.014&&(this.stopping||d>.17)) {
        if(d>.17)leg.anchor.between(leg.goal,leg.anchor,.17/d)
        // Leave room for the other boot while this one is still airborne.
        const x=leg.anchor.x-c.position.x,z=leg.anchor.z-c.position.z
        const co=Math.cos(yaw),si=Math.sin(yaw)
        const lane=d>.17 ? .129 : .093
        const side=leg.side*Math.max(0,lane-leg.side*(x*co-z*si))
        leg.anchor.x+=side*co
        leg.anchor.z-=side*si
      }
    }
    // A tight pivot keeps the support boot in place. Share its offset
    // with the free heel before touchdown, then hold through the turn.
    if(m==='Turn'&&r.start.y<.007&&r.start.distance(r.goal)<.094){
      r.offset.x=r.anchor.x-r.goal.x
      r.offset.z=r.anchor.z-r.goal.z
    }
    // A wide cut can leave the support boot on the far side of the
    // rest pose. Receive the weight outside that boot before gathering.
    this.gather=false
    if(m==='Stop'&&this.orbiting&&this.leadAge>0)this.collect=true
    if(this.blocked||(m==='Stop'&&(this.collect||gait(this.previous)))) {
      const contact=this.support>0 ? l.anchor : r.anchor
      // A continuous camera turn can leave a loaded boot facing across
      // the stop without a discrete cut. Keep the hip sharing its yaw.
      if(m==='Stop'&&Math.abs(angleDelta(contact.yaw,yaw))>1.42)this.collect=true
      const free=this.support>0 ? r : l
      const goal=free.goal
      const co=Math.cos(yaw),si=Math.sin(yaw)
      const dx=goal.x-contact.x,dz=goal.z-contact.z
      const toe=free.side*Math.sin(contact.yaw-yaw)
      const space=Math.max(.175+.035*Math.abs(toe),.126+.19*toe)
      const side=free.side*(dx*co-dz*si)
      const step=clamp(space-side,0,.36)*smooth(.39,.22,Math.abs(dx*si+dz*co))
      // The final turn can also come from a continuous camera pan.
      const close=side<.14&&Math.abs(dx*si+dz*co)<.155
      if(step>.006&&(this.collect||side<.115||close||toe>.35)) {
        this.collect=true
        this.gather=true
        const turn=free.side*.205*smooth(.22,.85,toe)
        const retreat=.076*smooth(.215,.36,step)
        this.landingStep.set(goal.x+free.side*co*step-si*retreat,0,goal.z-free.side*si*step-co*retreat,goal.yaw+turn)
      }
    }
    if(m==='Stop'&&this.leadAge>0)this.collect=true
    this.previous=m
  }
  private brake(leg:Leg) {
    const {start,goal,anchor,target}=leg
    // Transfer weight only after the opposite sole has landed.
    const transfer=.19,settled=.34
    if(leg.side===this.support) {
      if(this.age<receiveTime)target.step(start,anchor,this.age/receiveTime,Math.min(.026,.135*start.distance(anchor)))
      else {
        const d=anchor.distance(goal)
        const t=(this.age-transfer)/(settled-transfer)
        target.step(anchor,goal,t,clamp(.21*d,this.collect ? .032 : 0,.043))
        // Collect a wide plant around the other heel before settling.
        if(this.collect||d>.16) {
          const arc=leg.side*(this.collect ? .06 : .046*smooth(.16,.23,d))*Math.sin(Math.PI*clamp((t-.105)/.79))**2
          target.x+=arc*Math.cos(goal.yaw)
          target.z-=arc*Math.sin(goal.yaw)
        }
      }
    } else {
      const delay=start.y<.008 ? .036 : 0
      if(this.gather&&this.age>settled)target.step(this.landingStep,goal,(this.age-settled)/.145,.038)
      else {
        const t=(this.age-delay)/(transfer-delay)
        // The gathering arc can be longer than the direct step home.
        const waypoint=this.gather ? this.landingStep : goal
        const width=this.gather ? .097 : 0
        const distance=Math.max(start.distance(waypoint),2*width)
        target.step(start,waypoint,t,Math.min(.061,.25*distance))
        if(this.gather) {
          const side=leg.side*width*Math.sin(Math.PI*clamp((t-.11)/.78))**2
          target.x+=side*Math.cos(goal.yaw)
          target.z-=side*Math.sin(goal.yaw)
        }
      }
    }
  }
  private stride(leg:Leg,c:Controller,blend:number,dt:number) {
    const {target,raw,start,goal,anchor}=leg
    const run=c.motion==='Run', left=leg.side>0
    const p=(c.phase+(left ? 0 : .5))%1, release=run ? .282 : .574
    if(this.stopping) {
      if(leg.side===this.support)target.step(start,anchor,this.age/receiveTime,Math.min(.012,.06*start.distance(anchor)))
      else {
        const height=Math.max(raw.y,mix(start.y,.030,smooth(0,.068,this.age)))
        // Unload before the departing boot follows the incoming clip.
        target.between(start,raw,smooth(.003,.023,height))
        target.y=height
      }
      return
    }
    const land=(run ? .112 : .145)+smooth(.38,Math.PI,Math.abs(this.turn))*.072
    const other=this.legs[left ? 1 : 0]
    // If the leading heel must land again, hand the trailing boot over
    // to the shared support rule instead of following its first-step timer.
    if(this.firstStep&&this.age<land+.116&&!left&&other.redirect) {
      this.firstStep=false
      leg.locked=true
    }
    if(this.firstStep&&this.age<(left ? land : land+.116)) {
      // A cancelled pivot can leave the rear boot airborne. Keep the
      // leading foot loaded until then, preserving the planned strike time.
      const transfer=run&&this.leavingTurn ? smooth(.003,.063,this.legs[1].start.y) : 0
      // A sprint can be interrupted one frame into the stop clip. The
      // rear foot still needs to reach the floor before the next toe-off.
      const delay=.022*transfer+this.stopLanding
      // The leading foot steps out. The rear boot pushes from its old toe,
      // then unloads once the leading foot has received the weight.
      if(left) {
        if(!leg.locked) {
          // Share a late change of heading between this step and the next
          // instead of rotating the leading boot through the entire turn.
          const angle=run ? c.heading : !this.anticipating ? c.desiredHeading
            : start.yaw+.38*angleDelta(start.yaw,c.heading)
          const tracked=run&&this.age>dt+.00001
          const travel=tracked ? c.heading+clamp(angleDelta(c.heading,c.desiredHeading),-11*(land-this.age),11*(land-this.age)):angle
          const update=strike(leg.offset,c,travel,p,1)
          if(tracked)goal.between(goal,update,(1-Math.exp(-dt/.033))*smooth(.93,.52,this.age/land))
          else goal.copy(update)
          if(this.levelWalk){
            const outside=smooth(.12,.76,-this.turn)
            const width=.027+outside*.107
            const fromHip=.253-p-.025*outside
            const yaw=this.drift*fromHip*.9
            const direction=angle+yaw
            const a=angle+.5*yaw
            const length=fromHip*stride.Walk
            goal.set(c.position.x+length*Math.sin(a)+width*Math.cos(direction),0,
              c.position.z+length*Math.cos(a)-width*Math.sin(direction),direction+.0314)
          }
          if(this.restartWidth){
            goal.x+=this.restartWidth*Math.cos(angle)
            goal.z-=this.restartWidth*Math.sin(angle)
          }
          const change=run ? 0 : angleDelta(start.yaw,goal.yaw)
          goal.yaw-=change*.35*smooth(.12,.58,Math.abs(change))*smooth(1.8,1,Math.abs(change))
        }
        const t=Math.max(0,this.age-delay)/(land-delay)
        target.step(start,goal,t,run ? .043 : .035)
        if(this.leavingTurn&&!run){
          // Retrace the arc around the loaded shoe on a cancelled pivot.
          // Leave both endpoints and the contact phase untouched.
          const height=smooth(.012,.22,t)*smooth(.88,.54,t)
          const offset=.047*height*smooth(.04,.47,Math.abs(this.turn))
          target.x+=offset*Math.cos(c.heading)
          target.z-=offset*Math.sin(c.heading)
          target.y+=.52*offset
        }
        if(this.levelWalk){
          const a=smooth(.18,.745,-this.turn)*Math.sin(Math.PI*t)**2
          const co=Math.cos(start.yaw),si=Math.sin(start.yaw)
          target.x+=a*(.015*co+.048*si)
          target.z+=a*(.048*co-.015*si)
        }
        // At 180 degrees the short arc changes sign at the cut. Follow
        // the direction the hips actually took instead.
        const angle=angleDelta(start.yaw,goal.yaw)
        if(!run&&Math.abs(angle-this.turn)>Math.PI) {
          target.yaw=start.yaw+(angle+Math.sign(this.turn)*2*Math.PI)*smooth(.085,.915,t)
        }
        leg.locked=t>=.85
        anchor.copy(goal)
      } else {
        const lift=run ? Math.min(.13,land-.01) : land+.012
        const u=smooth(lift,land+.116,this.age)
        target.between(anchor,raw,u)
        const clearance=run ? .067 : .019+.043*smooth(.175,.445,anchor.distance(raw))
        target.y=Math.max(0,raw.y)*u+clearance*Math.sin(Math.PI*smooth(run ? lift-.051 : land,land+.116,this.age))
        if(delay&&this.age<delay+.012)target.y=start.y*smooth(delay+.012,0,this.age)
        // Spread the extra twist across the outgoing foot's free swing.
        if(run)target.yaw=raw.yaw+angleDelta(raw.yaw,anchor.yaw)*smooth(lift+.052+.05*transfer,lift-.026,this.age)
      }
      return
    }
    if(this.age<blend&&!leg.locked&&leg.liftTime<0) {
      if(start.y<.01) {
        const u=smooth(.022,blend*.88,this.age)
        if(p>=release || this.age>dt+.00001&&u>0&&leg.last.y>.003){
          target.between(anchor,raw,u)
          target.y=Math.max(raw.y,.158*u*(1-u))
          if(p>=release&&(!run||p<.968||u<.6)||target.y>.004)return
          anchor.copy(target)
        }else anchor.copy(leg.last)
        anchor.y=0
        leg.locked=true
      } else {
        // On a gait change the new support leg may still be airborne in
        // the outgoing pose. Aim its heel before accepting the weight.
        if(p<release) {
          strike(goal,c,c.heading,p,leg.side)
          target.between(raw,goal,smooth(0,.76*blend,this.age)*smooth(0,.035,p)*(run ? smooth(release,.162,p) : 1))
        }
        target.y=Math.max(raw.y,mix(start.y,0,smooth(0,blend,this.age)))
        if(p>=release&&(!run||p<.968)||target.y>.004)return
        anchor.copy(target)
        anchor.y=0
        leg.locked=true
      }
    }
    // Redirect a sprint with a short step. In a walk the only loaded foot
    // stays planted until its partner lands, including on rapid reversals.
    const steering=run&&p<release-.012&&
      (Math.abs(c.angular)>5||Math.abs(angleDelta(anchor.yaw,c.heading))>.79)&&Math.abs(angleDelta(anchor.yaw,raw.yaw))>.3
    // A large turn may start one sample before heel strike. Redirect
    // that boot while its partner still supports the body. A second
    // command can change the same step only before the handover ends.
    let redirect=false
    if(!run&&this.changedAt===c.time&&this.cutWeight<.9&&Math.abs(c.angular)>3) {
      const overlap=release-.5
      const error=Math.abs(angleDelta(leg.last.yaw,c.desiredHeading))
      const late=error>1
      const reverse=Math.abs(this.lastTurn)>1&&error>.67
      const incoming=p>.977&&(late||reverse)&&Math.abs(angleDelta(leg.last.yaw,this.departure))<.47
      const transferring=leg.redirect||p<overlap+(late ? .018 : .008)
        &&p-dt<overlap+(late ? .008 : 0)
      // Never pivot off a support already lifted by the reach limit.
      redirect=error>.6&&(incoming||transferring)&&other.last.y<.003
    }
    const restart=redirect&&(leg.liftTime<0||leg.redirect)
    if(restart||leg.liftTime<0&&leg.locked&&(steering||p>=release&&this.age<blend&&!other.redirect)) {
      // A planted sprint can be out of reach after a hard cut. Carry
      // the requested support through the redirect. Copying the solved
      // footprint would apply its extension reserve twice.
      leg.start.copy(steering ? anchor : leg.last)
      leg.redirect=redirect
      if(redirect) {
        const turn=angleDelta(leg.last.yaw,c.desiredHeading)
        const guided=smooth(1.45,.95,Math.abs(turn))
        const yaw=leg.last.yaw+(.70-.15*guided)*turn,co=Math.cos(yaw),si=Math.sin(yaw)
        const inside=smooth(0,.72,leg.side*turn)
        const side=leg.side*(.08+inside*(.12-.093*guided)),z=.252-.006*inside+.054*guided
        goal.set(c.position.x+side*co+z*si,0,c.position.z+z*co-side*si,yaw)
      }
      leg.liftTime=c.time-(redirect||run&&p>=release ? dt : 0)
      leg.locked=false
    }
    // During a redirect the old toe-off key can pass while this short
    // step is still airborne. Accept only an early return to stance.
    // Otherwise carry the boot into the next normal swing.
    if(run&&leg.liftTime>=0){
      const t=(c.time-leg.liftTime)/.12
      if(!leg.locked&&t>=.62&&p<.104&&raw.y<.005){
        anchor.copy(raw)
        anchor.y=0
        leg.locked=true
      }
      if(t<1||!leg.locked&&p<.34){
        target.step(leg.start,leg.locked ? anchor : raw,t,.047)
        // A wall can delay heel strike past the redirect timer. Unload
        // the clearance on approach, before the first grounded sample.
        const clearance=leg.locked ? smooth(1,.78,t)
          : smooth(.344,.284,p)*Math.max(smooth(1,.78,t),smooth(.104,.16,p))
        target.y=Math.max(target.y,.035*smooth(0,.34,t)*clearance)
        target.y=Math.max(target.y,raw.y)
        return
      }
      leg.liftTime=-1
    }else if(leg.liftTime>=0) {
      const dest=leg.redirect ? goal : raw
      const t=(c.time-leg.liftTime)/(leg.redirect ? replantTime : .105)
      if(t>=.80&&!leg.locked&&p<release&&raw.y<.004) {
        // Carry the offset of the new foothold through the next toe-off.
        leg.offset.set(dest.x-raw.x,0,dest.z-raw.z,angleDelta(raw.yaw,dest.yaw))
        anchor.copy(dest)
        anchor.y=0
        leg.locked=true
      }
      if(t<1||leg.redirect&&p>.9) {
        target.step(leg.start,leg.locked ? anchor : dest,t,leg.redirect ? .032 : .037)
        target.y=Math.max(target.y,raw.y)
        return
      }
      leg.liftTime=-1
      leg.redirect=false
    }
    const hold=other.redirect&&c.time-other.liftTime<replantTime&&p>.5
    // Start the fade when the toe actually unloads, even after an
    // extended transfer. Do not skip the beginning of the swing.
    if(hold)leg.releasePhase=p
    else if(p<.5)leg.releasePhase=0
    const contact=hold||p<release||raw.y<.004&&(p>.97||p<release+.018)
    if(!leg.locked&&contact&&raw.y<.004&&(!run||p<.208||p>.97)) {
      this.guideLanding(leg,c,p>.9 ? p : 1,dt)
      leg.locked=true
      if(run&&leg.last.y<.003)anchor.copy(leg.last)
      else anchor.copy(target)
      anchor.y=0
    }
    if(leg.locked) {
      if(contact) {
        target.copy(anchor)
        leg.offset.set(anchor.x-raw.x,0,anchor.z-raw.z,angleDelta(raw.yaw,anchor.yaw))
      } else {
        // Fade only the previous correction into the swing, never the
        // authored lift, kick or period of ballistic flight.
        const push=Math.max(release,leg.releasePhase)
        // After a late handover, start the lift at the actual planted
        // footprint. The authored heel may already be well above it.
        if(leg.releasePhase>release) {
          const u=smooth(push+.012,push+.111,p)
          target.between(anchor,raw,u)
          target.y=raw.y*smooth(push,push+.038,p)
          if(u===1)leg.locked=false
          return
        }
        const k=1-smooth(push,push+.14,p)
        target.x+=leg.offset.x*k
        target.z+=leg.offset.z*k
        target.yaw+=leg.offset.yaw*k
        // A large world-space offset can otherwise fold an extended
        // knee in one sample when the body is turning at toe-off.
        if(!run&&p<push+.11) {
          const reach=leg.offset.x**2+leg.offset.z**2
          const stay=.81*smooth(.17*.17,.46*.46,reach)*smooth(push+.11,push+.006,p)
          target.x=mix(target.x,anchor.x,stay)
          target.z=mix(target.z,anchor.z,stay)
          // Taper the inherited boot direction and forward offset while
          // the rolled toe unloads. Keep the tread in the flight band.
          if(raw.y>.004&&this.drop>.012){
            const turn=smooth(.54,1.15,Math.abs(leg.offset.yaw))
            const keep=.72*turn*smooth(.012,.074,this.drop)*smooth(.056,.009,p-push)
            target.between(target,anchor,keep)
            target.y+=.004*keep
          }
        }
        if(k===0)leg.locked=false
      }
    }
  }
  // A second steering command can delay toe-off until the other
  // boot is far ahead. Measure that distance in the planted boot's
  // frame. A step across the body needs no extra forward clearance.
  private passing(stance:Leg,swing:Leg) {
    if(swing.releasePhase<=.574)return 0
    const a=swing.anchor,b=stance.target
    const span=(b.x-a.x)*Math.sin(b.yaw)+(b.z-a.z)*Math.cos(b.yaw)
    return smooth(.465,.715,span)*smooth(.574,.676,swing.releasePhase)
  }
  // During the passing step keep the free boot on its own side of the
  // planted one. Fade back to the new direction before the next heel strike.
  private guideSwing(phase:number) {
    const i=phase<.5 ? 0 : 1
    const stance=this.legs[i],swing=this.legs[1-i]
    if(!stance.locked||swing.liftTime>=0)return 0
    const p=phase-i*.5
    // A foot released late can clear a height threshold in one tick.
    // Ease both corrections in from its actual release, not clip time.
    const age=p+.5-swing.releasePhase
    const release=smooth(0,.056,age)
    const delay=this.passing(stance,swing)
    const space=release*smooth(.002,.015,swing.target.y)
    const advance=delay ? mix(1,smooth(0,.18,age),delay) : 1
    const weight=space*advance*smooth(.105,.203,p)*smooth(.47,.31,p)
    if(weight===0)return delay
    const yaw=clamp(angleDelta(stance.raw.yaw,stance.target.yaw),-.81,.81)
    const x=swing.raw.x-stance.raw.x,z=swing.raw.z-stance.raw.z
    const co=Math.cos(yaw),si=Math.sin(yaw)
    const dx=stance.target.x+co*x+si*z-swing.raw.x
    const dz=stance.target.z+co*z-si*x-swing.raw.z
    const scale=weight*.11/Math.max(.11,Math.hypot(dx,dz))
    swing.target.x+=dx*scale
    swing.target.z+=dz*scale
    swing.target.yaw+=yaw*space*smooth(.105,.232,p)*smooth(.47,.31,p)*.74
    return delay
  }
  // Steer around the side and then the tip of the loaded boot. The
  // supporting direction depends on both progress and actual clearance.
  // Apply after landing guidance so a late turn cannot undo the clearance.
  private clearToe(phase:number,delay:number) {
    const i=phase<.5 ? 0 : 1
    const stance=this.legs[i],swing=this.legs[1-i]
    if(!stance.locked||swing.liftTime>=0||swing.target.y<=.003)return
    const p=phase-i*.5
    const ax=swing.target.x-stance.target.x,az=swing.target.z-stance.target.z
    const cs=Math.cos(stance.target.yaw),sn=Math.sin(stance.target.yaw)
    const side=swing.side*(ax*cs-az*sn)
    const forward=ax*sn+az*cs
    const depth=.465*(1+delay)
    if(side>=.315||forward>=.44||forward<=-depth)return
    const yaw=angleDelta(stance.raw.yaw,stance.target.yaw)
    // Fade on all three edges, including lateral exit from the turn.
    const range=smooth(.315,.18,side)*smooth(-depth,-.115,forward)*smooth(.44,.155,forward)
    const release=smooth(0,.056,p+.5-swing.releasePhase)
    // A continuous reversal passes through zero relative yaw. Retain
    // clearance there to avoid a sudden inward and outward impulse.
    const steering=Math.max(Math.abs(yaw)+.35*this.cutWeight,.98*this.cutWeight)
    const u=release*range*smooth(0,.342,steering)
    const weight=smooth(.1,.205,p)*smooth(.477,.385,p)*smooth(.003,.011,swing.target.y)
    if(u*weight===0)return
    const angle=Math.PI*.5*mix(smooth(-.04,.29,forward),smooth(.195,.405,p),.67*(1-delay))
    const a=Math.cos(angle),b=Math.sin(angle)
    const turn=swing.side*Math.sin(swing.target.yaw-stance.target.yaw)
    const span=.146+a*Math.max(-.105*turn,.045*turn)
    const amount=clamp(span-side*a+(.166-forward)*b,0,.305)*u*weight
    swing.target.x+=amount*(swing.side*a*cs+b*sn)
    swing.target.z+=amount*(-swing.side*a*sn+b*cs)
  }
  private pivot(leg:Leg,c:Controller,blend:number) {
    const {target,raw,start,anchor}=leg
    const distance=start.distance(leg.goal)
    const loaded=c.motion==='Turn' ? leg.side<0 : leg.side>0
    if(loaded) {
      if(start.y<.007&&distance<(c.motion==='Turn' ? .094 : .145)) {
        target.between(anchor,raw,smooth(.378,.475,c.phase))
        if(c.phase>.345)target.y=raw.y
      } else if(c.motion==='Turn'&&c.phase<.35&&
          (start.y<.007||start.y<.040&&distance>.24)) {
        // A long outgoing stride needs a new support point. Start the
        // lateral transfer only after the outgoing toe has left the floor.
        target.step(start,leg.goal,this.age/blend,.035)
      } else {
        const u=smooth(0,blend,this.age)
        const contact=smooth(0,blend*.98,this.age)*(1-smooth(.35,.47,c.phase))
        target.between(raw,leg.goal,contact)
        target.y=Math.max(raw.y,mix(start.y,0,u)+.085*u*(1-u))
      }
    } else if(start.y<.007) {
      const tight=distance>.225
      const u=smooth(tight ? 0 : blend*.72,blend+(tight ? .036 : .090),this.age)
      target.between(anchor,raw,u)
      // Pass yaw into the authored pivot before the heading wraps.
      if(tight&&c.motion==='Turn')target.yaw=anchor.yaw+angleDelta(anchor.yaw,raw.yaw)*smooth(0,blend,this.age)
      // A trailing knee blended from a long stride can push the outgoing
      // boot well below the plane. Correct the endpoint before adding the
      // clearance arc so it cannot cancel the arc during weight transfer.
      const lift=c.motion==='Turn' ? mix(.084,.150,smooth(.06,.225,distance)) : tight ? .150 : .084
      target.y=Math.max(0,raw.y)*(tight ? 1 : u)+lift*u*(1-u)
    } else {
      const u=smooth(0,blend,this.age)
      target.y=Math.max(raw.y,mix(start.y,0,u)+.116*u*(1-u))
    }
  }
  private land(leg:Leg,c:Controller) {
    // A wall may shorten the dash. Reposition the landing foot while it is
    // still up, keeping the original vertical trajectory and landing time.
    const u=smooth(.45,.635,c.phase)
    const remaining=dodgeRange-dodgeTravel(c.phase)
    leg.target.x+=u*(this.landing.x-c.position.x-remaining*Math.sin(c.heading))
    leg.target.z+=u*(this.landing.z-c.position.z-remaining*Math.cos(c.heading))
  }
  private settle(leg:Leg,c:Controller) {
    const {phase:p}=c
    const turn=c.motion==='Turn'
    // Smooth the final heel approach as weight returns after the pivot.
    // Only horizontal motion is steered; flight height and ankle pitch
    // continue to come from the action.
    const left=leg.side>0
    if(leg.raw.y>.022||p<(left ? .83 : .55)||p>(left ? .966 : .69))return
    const yaw=turn ? c.heading+Math.PI*(1-turnAmount(p)) : c.heading
    const origin=turn ? c.position : this.landing
    leg.goal.rest(origin,yaw,leg.side,0,leg.target.y)
    leg.target.between(leg.target,leg.goal,smooth(turn ? .022 : .009,.002,leg.raw.y))
  }

  private rotateHips(angle:number) {
    Quaternion.RotationAxisToRef(this.up,angle,this.orient)
    this.orient.multiplyToRef(this.pelvis.rotationQuaternion,this.pelvis.rotationQuaternion)
    this.actor.optics.update()
  }
  // Preserve separate lanes while the free leg passes the planted boot.
  private split(c:Controller,runCut:boolean) {
    const [l,r]=this.legs
    const a=l.target,b=r.target
    // In a sprint-to-pivot transfer a nearly landed foot can be at toe
    // height for several updates. Give the lateral clearance to the free
    // shoe before the supporting tread touches, then keep its anchor.
    const pivot=c.motion==='Turn'
    const low=pivot?.0035:.002
    const high=pivot?.030:c.motion==='Walk'?.022:mix(.026,.06,smooth(.094,.2,this.age))
    const u=smooth(low,high,a.y),v=smooth(low,high,b.y)
    // Fade out the clearance as the sprint straightens, before the last
    // steering offset is discarded.
    const transfer=c.motion==='Turn' ? smooth(0,.046,this.age)*smooth(.36,.286,c.phase)
      : c.motion==='Run' ? smooth(0,.032,this.age)*Math.max(smooth(.003,.58,this.runSwing),runCut ? smooth(blendTime('Run'),.095,this.age) : 0) : 1
    const first=this.anticipating ? smooth(0,.07,c.time-this.changedAt)*smooth(.366,.251,this.age) : 0
    // A returning sprint can have two opposite, half-unloaded soles.
    // Their available lateral travel adds up through the change of support.
    const movable=this.leavingTurn&&runCut ? Math.min(1,u+v) : Math.max(u,v)
    const active=movable*transfer*(c.motion==='Walk' ? Math.max(smooth(0,.072,this.leadAge),first) : 1)
    if(!active)return
    // Start in the outgoing shoes' frame, then follow the torso. The
    // player's heading may already have reversed during the crossfade.
    const turn=c.motion==='Run' ? angleDelta(c.heading,b.yaw+.5*angleDelta(b.yaw,a.yaw)) : 0
    const share=smooth(.09,.033,this.age)*smooth(.59,1.32,Math.abs(turn))
    const yaw=c.heading+share*clamp(turn,-.48,.48)
    const co=Math.cos(yaw),si=Math.sin(yaw)
    const dx=a.x-b.x,dz=a.z-b.z
    const across=dx*co-dz*si+l.offsetAnkle(yaw)-r.offsetAnkle(yaw),along=dx*si+dz*co
    const width=c.motion==='Turn' ? .232 : c.motion==='Run' ? mix(.216,.199,smooth(.10,.20,this.age)) : .199
    let amount=clamp(width-across,0,.48)*smooth(.59,.206,Math.abs(along))*active
    if(c.motion==='Run'){
      const gap=dx*co-dz*si+l.edge(co,-si)-r.edge(co,-si)
      const edge=smooth(.415,.28,Math.abs(along))*smooth(.23,.128,Math.abs(a.y-b.y))
      const lift=clamp(.13-gap,0,.49)*edge*active
      amount=Math.max(amount,lift)
    }
    const alpha=u/(u+v)
    a.x+=alpha*amount*co;a.z-=alpha*amount*si
    b.x-=(1-alpha)*amount*co;b.z+=(1-alpha)*amount*si
  }
  // Predict the next heel strike on the curved path. One walk cycle is
  // one second, so its remaining phase gives time to the next strike.
  // Start at the last world-space footprint, even on the first short step.
  private follow(c:Controller,leg:Leg,dt:number){
    const t=(c.phase+(leg.side>0?0:.5))%1
    const arrival=t<.2&&leg.swinging
    const p=arrival ? t+1 : t
    if(!arrival&&t<.574||leg.redirect||leg.liftTime>=0||leg.releasePhase>.574){
      leg.swinging=false
      return
    }
    if(!leg.swinging){
      const opening=leg.side<0&&this.firstStep&&this.age<.27
      if(opening){
        if(this.legs[0].target.y>.001){
          leg.target.copy(leg.anchor)
          return
        }
      }else if(p>.574+.04)return
      leg.startArc.copy(leg.last)
      leg.liftPhase=opening?Math.max(.586,p-dt):.574
      leg.swinging=true
    }
    const end=.996,time=clamp((p-leg.liftPhase)/(end-leg.liftPhase))
    const entry=leg.startArc,target=leg.target
    const u=smooth(.018,.976,time)
    // The loaded foot is about a quarter stride ahead. Integrate forward
    // speed along a circle; use the straight-line limit at zero yaw rate.
    const offset=.24+(1-p)
    const theta=this.drift*offset,spin=Math.sin(theta),cs=Math.cos(theta)
    const dx=Math.abs(this.drift)>.002 ? stride.Walk*(1-cs)/this.drift : 0
    const dz=Math.abs(this.drift)>.002 ? stride.Walk*spin/this.drift : stride.Walk*offset
    const posX=dx+.024*leg.side*cs, posZ=dz-.024*leg.side*spin
    const co=Math.cos(c.heading),si=Math.sin(c.heading)
    const sx=entry.x-c.position.x,sz=entry.z-c.position.z
    const x=sx*co-sz*si,z=sx*si+sz*co
    const rise=Math.sin(Math.PI*time),arc=rise*rise
    const forward=mix(z,posZ,u)
    const width=.090+.051*smooth(1.54,3.85,Math.abs(this.drift))
    const across=mix(mix(x,posX,u),leg.side*width,arc)
    const high=Math.max(leg.raw.y,.071*rise)
    const toe=leg.side*.0314
    const yaw=c.heading+mix(angleDelta(c.heading,entry.yaw),theta+toe,u)
    target.set(c.position.x+across*co+forward*si,high,c.position.z+forward*co-across*si,yaw)
    // If the camera eases off mid-swing the feet may point toward each
    // other. Give the free boot room around the loaded toe and turn it out.
    if(target.y>.003){
      const stance=this.legs[leg.side>0 ? 1 : 0].last
      const turn=angleDelta(stance.yaw,target.yaw)
      const mid=stance.yaw+.5*turn
      const cx=Math.cos(mid),sz=Math.sin(mid)
      const x=target.x-stance.x,z=target.z-stance.z
      const depth=x*sz+z*cx
      const side=leg.side*(x*cx-z*sz)
      const inward=-leg.side*Math.sin(.5*turn)
      const room=.119+Math.max(.335*inward,-.079*inward)
      const amount=clamp(room-side,0,.172)*smooth(.365,.123,Math.abs(depth))*smooth(.003,.046,high)
      const weight=smooth(.37,.135,Math.abs(depth))*smooth(.004,.047,high)
      target.yaw+=leg.side*clamp(2*inward-.13,0,.98)*weight*.26
      target.x+=leg.side*amount*cx
      target.z-=leg.side*amount*sz
    }
    if(arrival||t>.91&&leg.locked){
      leg.anchor.copy(target)
      leg.anchor.y=target.y=0
      leg.offset.set(target.x-leg.raw.x,0,target.z-leg.raw.z,angleDelta(leg.raw.yaw,target.yaw))
      leg.locked=true
      leg.swinging=false
    }
  }
  // An abrupt change may need a complete weight transfer before the next
  // clip contact. Keep the loaded boot fixed and step around it.
  private switchFeet(c:Controller,dt:number,snap:boolean,look:Look,rolling:boolean) {
    if(snap||c.motion!=='Walk'||this.stopping||c.preview) {
      this.lead=0
      if(snap||c.motion!=='Stop')this.orbiting=false
      return false
    }
    const turn=angleDelta(this.departure,c.heading)
    const change=angleDelta(this.departure,c.desiredHeading)
    // Use a shorter transfer only on curves too tight for the normal
    // half-second stance. Stay on that arc through the last recovery step.
    const spin=Math.abs(this.arcRate)
    const curve=spin>1.46||this.lead!==0&&spin>.86
    const entering=!this.lead
    const reversing=entering&&this.leavingTurn&&this.age<.05&&Math.abs(change)>1.2
    this.orbiting=curve||reversing||!entering&&this.orbiting
    const orbit=this.orbiting
    const steer=curve||!this.levelWalk&&(Math.abs(turn)>dt*4||Math.abs(change)>.94)
    // Keep the authored swing for small steering and the established
    // landing predictor for alternating cuts. Continuous camera rotation
    // can resemble repeated key presses at a low sampling rate.
    // At the reach limit an extended trailing leg may already have
    // left the floor, even while the animation is still loading its toe.
    const lifted=!this.lead&&this.cutWeight<.9&&this.drop>=maxDrop&&Math.abs(change)>1.1&&
      ((this.legs[0].target.y<.001&&this.legs[0].last.y>.003)||(this.legs[1].target.y<.001&&this.legs[1].last.y>.003))
    // A fading steering correction must not hold the previous plant
    // through another sharp turn once the leg is close to full reach.
    const stretched=this.cutStart<0&&this.cutWeight>0&&this.drop>.025&&Math.abs(change)>.94
    if(!this.lead&&!curve&&!rolling&&!lifted&&!stretched&&!(this.receiving&&this.age<.24)&&(this.anticipating||this.cutStart>=0||this.cutWeight>0||this.age<.08&&Math.abs(change)<.6))return false
    if(steer)this.lastSteer=c.time
    if(!this.lead) {
      if(!steer)return false
      const [l,r]=this.legs
      if(l.last.y<.003&&r.last.y<.003) {
        const co=Math.cos(c.desiredHeading),si=Math.sin(c.desiredHeading)
        const dl=(l.last.x-c.position.x)*co-(l.last.z-c.position.z)*si
        const dr=(r.last.x-c.position.x)*co-(r.last.z-c.position.z)*si
        this.lead=dl+dr>0 ? -1 : 1
      } else this.lead=l.last.y<r.last.y ? -1 : 1
      this.planted.copy(this.legs[this.lead>0 ? 1 : 0].last)
      this.planted.y=0
      this.stepTime=-1
      this.firstStep=false
      this.direction=this.departure
      this.circle=0
      for(const leg of this.legs){
        leg.liftTime=-1
        leg.redirect=false
        leg.releasePhase=0
      }
    }
    const i=this.lead>0 ? 0 : 1
    const free=this.legs[i],fixed=this.legs[1-i]
    const p=(c.phase+(i ? .5 : 0))%1

    // Delay the hips just enough to keep the support leg on the same
    // side of the yaw branch cut until the other tread is loaded.
    // Filter signed yaw to distinguish a sustained curve from alternating
    // cuts. A curved stride advances the outer leg and shortens the inner.
    this.circle=this.circle*Math.exp(-dt/.21)+turn
    const drive=smooth(1.14,1.95,Math.abs(this.circle))
    const facing=angleDelta(this.direction,c.heading)
    const cap=(10+drive*3)*dt
    const step=clamp(facing*(1-Math.exp(-dt/.055)),-cap,cap)
    const twist=angleDelta(this.planted.yaw,this.direction+step)
    const span=orbit ? .72 : 1.34
    this.direction+=step+clamp(twist,-span,span)-twist
    const adjustment=angleDelta(c.heading,this.direction)
    this.rotateHips(adjustment)
    for(const leg of this.legs)leg.sample(look)
    if(this.stepTime<0) {
      this.toeOff.copy(free.last)
      this.stepTime=c.time-dt
      // Speed up the hand-off if the planted boot already trails
      // the centre of mass on the new line of travel.
      const behindFoot=(c.position.x-this.planted.x)*Math.sin(c.desiredHeading)+(c.position.z-this.planted.z)*Math.cos(c.desiredHeading)
      this.interval=lifted ? .184 : transferTime-.018*smooth(.301,.399,behindFoot)
      // A quick pivot may miss the authored heel strike. Once the hips
      // face the new line, recover the walk rhythm within the distance
      // the supporting leg can still cover without moving its footprint.
      if(!lifted&&!steer&&!c.braking&&this.age>blendTime('Walk')&&
         Math.abs(c.angular)<1.3&&Math.abs(adjustment)<.08&&c.time-this.lastSteer>.08){
        const available=Math.min(.27,(.33-behindFoot)/stride.Walk)
        const phase=p-dt
        const arrival=(phase+Math.max(1,Math.round(transferTime/dt))*dt)%1
        if(arrival<.11||arrival>.326){
          // Each change of support alternates the clip by half a cycle.
          // Aim for the middle of the receiving stance and spread the
          // remaining time evenly across at most three recovery steps.
          let period=.23
          for(let n=1;n<=3;n++){
            const centre=.21-phase-.5*(n-1)
            const goal=centre+Math.ceil(n*.20-.117-centre)
            if(goal-.117<=available*n){
              period=Math.max(.20,goal/n)
              break
            }
          }
          this.interval=Math.max(transferTime,Math.min(period,available))
        }
      }
      if(curve&&!entering){
        const lateral=Math.abs(angleDelta(this.planted.yaw,c.heading))
        this.interval=clamp((.77-.43*lateral)/spin,.145,.30)
      }
      const dx=this.planted.x-this.toeOff.x,dz=this.planted.z-this.toeOff.z
      // Guide a long back-to-front pass in the planted boot's frame.
      // Start outside its heel, then rotate towards the receiving foot.
      // A reversal in double support should first unload the back toe.
      const behind=dx*Math.sin(this.planted.yaw)+dz*Math.cos(this.planted.yaw)
      const loaded=smooth(.574,.5,p)*smooth(Math.PI*.5,Math.PI*.75,Math.abs(change))
      this.sweep=lifted ? 0 : smooth(.43,.66,behind)*(1-.8*loaded)
    }
    // If a second turn interrupts the recovery, return to pivot timing
    // at the same point in the swing, keeping the planted boot fixed.
    if(this.interval>.184&&steer&&!curve){
      const progress=clamp((c.time-dt-this.stepTime)/this.interval)
      this.interval=transferTime
      this.stepTime=c.time-dt-progress*this.interval
    }
    // Anticipate the heading at landing, then freeze the destination
    // as the sole approaches the floor.
    const remaining=this.interval-(c.time-this.stepTime)
    // Hand off on the nearest sampled pose. Rounding every landing up
    // leaves the inside shoe planted for an extra slice of the turn.
    const left=remaining<.5*dt ? 0 : remaining
    const t=1-left/this.interval
    const driveTurn=smooth(.21,1.17,Math.abs(this.circle))*smooth(.12,.008,c.time-this.lastSteer)
    let goalX:number,goalZ:number,toward:number
    if(orbit){
      // Aim the landing ahead of the hips on an arc. Bound the yaw
      // change from the loaded sole until the other foot takes over.
      const yaw=this.direction+clamp(angleDelta(this.direction,c.heading),-.32,.32)
      const forecast=clamp(this.arcRate*(left+.063),-.78,.78)
      const forward=.093+left*1.07+this.interval*.18
      const heel=yaw+forecast*.3
      const width=.094*free.side
      goalX=c.position.x+forward*Math.sin(heel)+width*Math.cos(yaw)
      goalZ=c.position.z+forward*Math.cos(heel)-width*Math.sin(yaw)
      const aim=yaw+forecast+.036*free.side
      const delta=angleDelta(this.planted.yaw,aim)
      toward=this.planted.yaw+clamp(delta,-.97,.97)
    }else{
      const direct=clamp(angleDelta(this.direction,c.desiredHeading),-10*left,10*left)
      const velocity=clamp(this.circle/.21,-14,14)
      const aim=this.direction+mix(direct,left*velocity,drive)
      const co=Math.cos(aim),si=Math.sin(aim)
      const x=this.planted.x-c.position.x,z=this.planted.z-c.position.z
      const plantedX=(x*co-z*si)*free.side
      const side=free.side*clamp(plantedX+.162,.113,.217)
      const inner=free.side*this.circle>0 ? driveTurn : 0
      const shank=free.side*(.19-.016*(1-inner))
      const outward=mix(side,shank,driveTurn)
      const phase=(p+left)%1
      const natural=smooth(.16,.055,Math.abs(adjustment))*smooth(.355,.242,phase)
      const advance=.077+1.11*left+.147*natural*smooth(.215,.011,phase)*(1-inner)-.164*inner
      const heading=aim+.07*free.side
      const inside=free.side*angleDelta(this.planted.yaw,heading)
      const relief=.72*Math.max(0,-inside-.21)*smooth(.3,.075,Math.abs(x*si+z*co-advance))
      toward=heading+relief*free.side*(1-drive)+drive*velocity*.018
      goalX=c.position.x+outward*co+advance*si
      goalZ=c.position.z+advance*co-outward*si
    }
    const correction=smooth(.028,.108,Math.hypot(this.receive.x-goalX,this.receive.z-goalZ))
    const response=1-correction*Math.exp(-dt/.011)
    const weight=t<=dt/this.interval+.0001 ? 1 : smooth(.96,.3,t)*response
    this.receive.x=mix(this.receive.x,goalX,weight)
    this.receive.z=mix(this.receive.z,goalZ,weight)
    this.receive.yaw+=angleDelta(this.receive.yaw,toward)*weight
    fixed.target.copy(this.planted)
    fixed.locked=true
    free.target.step(this.toeOff,this.receive,t,.044)
    // A longer transfer needs a little more time above the floor.
    if(this.interval>.15) {
      const lift=Math.sin(Math.PI*t)
      free.target.y+=.016*lift*smooth(.15,.215,this.interval)
    }
    free.locked=false
    // The incoming boot passes outside the planted heel and toe.
    const sepX=free.target.x-fixed.target.x,sepZ=free.target.z-fixed.target.z
    const headingArc=this.direction+smooth(.32,.84,t)*angleDelta(this.direction,this.receive.yaw)
    const sweep=this.sweep
    const face=sweep ? headingArc+.72*sweep*smooth(.77,.46,t)*angleDelta(headingArc,this.planted.yaw) : headingArc
    const cs=Math.cos(face),sn=Math.sin(face)
    const sideGap=free.side*(sepX*cs-sepZ*sn)
    const depth=sepX*sn+sepZ*cs
    // Start clearing the opposite boot earlier on a longer step.
    const longStep=this.interval>transferTime
    const margin=smooth(longStep ? 1.25 : mix(.576,1.04,sweep),longStep ? .25 : mix(.165,.21,sweep),Math.abs(depth))
    const widen=margin*smooth(.09,longStep ? .38 : mix(.5,.41,sweep),t)
    const amount=clamp(.198-.009*driveTurn-sideGap,0,longStep ? .394 : .294)*widen
    free.target.x+=amount*free.side*cs
    free.target.z-=amount*free.side*sn
    // As the toes converge on a turn, the ankles can be separated while
    // the toe boxes overlap. Lead the free boot around the fixed one.
    const angle=free.side*angleDelta(this.planted.yaw,free.target.yaw)
    if(angle<-.16){
      const mid=this.planted.yaw+.5*angle*free.side
      const cm=Math.cos(mid),sm=Math.sin(mid)
      const x=free.target.x-this.planted.x,z=free.target.z-this.planted.z
      const width=(x*cm-z*sm)*free.side, fore=x*sm+z*cm
      const radius=Math.hypot(free.target.x-c.position.x,free.target.z-c.position.z)
      const margin=smooth(.41,.12,Math.abs(fore))*smooth(.09,.72,t)*smooth(.418,.27,radius)
      const turn=clamp(-angle-.17,0,.91)*.21*margin
      free.target.yaw+=free.side*turn
      const overlap=Math.max(0,-Math.sin((angle+turn)*.5))
      const shift=clamp(.133+.315*overlap-width-.032*turn,0,.137)*margin
      free.target.x+=free.side*cm*shift
      free.target.z-=free.side*sm*shift
    }
    if(orbit){
      // Measure width across the pelvis, then leave room for the inside
      // heel or toe. Only the foot in the air can move sideways.
      const a=this.legs[0].socket,b=this.legs[1].socket
      const yaw=Math.atan2(b.z-a.z,a.x-b.x)
      const co=Math.cos(yaw),si=Math.sin(yaw)
      const x=free.target.x-fixed.target.x,z=free.target.z-fixed.target.z
      const projected=free.side*(x*co-z*si+free.offsetAnkle(yaw)-fixed.offsetAnkle(yaw))
      const room=.242+.065*smooth(-.10,-.77,angle)
      const trim=smooth(.042,.27,t)*clamp(projected-room,0,.336)*free.side
      free.target.x-=trim*co
      free.target.z+=trim*si
      // Do not hand off to a footprint left behind the new path when
      // the view and the movement keys turn in opposite directions.
      const rx=free.target.x-c.position.x,rz=free.target.z-c.position.z
      const radius=Math.hypot(rx,rz)
      if(radius>.31){
        const span=Math.hypot(free.target.x-fixed.target.x,free.target.z-fixed.target.z)
        const trim=clamp(span-.176,0,radius-.31)/radius*smooth(.06,.78,t)
        free.target.x-=rx*trim
        free.target.z-=rz*trim
      }
      const mid=this.planted.yaw+.5*angle*free.side
      const cx=Math.cos(mid),sz=Math.sin(mid)
      const dx=free.target.x-fixed.target.x,dz=free.target.z-fixed.target.z
      const gap=free.side*(dx*cx-dz*sz+free.edge(cx,-sz)-fixed.edge(cx,-sz))
      const margin=smooth(.42,.24,Math.abs(dx*sz+dz*cx))*smooth(.09,.53,t)
      const opening=clamp(.117-gap,0,.124)*margin*free.side
      free.target.x+=opening*cx
      free.target.z-=opening*sz
    }
    // The clearance arc must settle with the contact. A frame boundary
    // can fall between the visible touchdown and the support handoff.
    if(t>.915&&c.time-dt-this.stepTime>.88*this.interval&&free.last.y<.003){
      free.target.x=free.last.x
      free.target.z=free.last.z
      free.target.yaw=free.last.yaw
    }
    if(t>=1) {
      // Resume the gait only if its receiving foot matches this transfer.
      const advance=(free.target.x-c.position.x)*Math.sin(c.heading)+(free.target.z-c.position.z)*Math.cos(c.heading)
      // A boot can still be far off the new line after a reversal.
      // Recover the stance before holding it for a full walking beat.
      const centered=!orbit||Math.abs((free.target.x-c.position.x)*Math.cos(c.heading)-
        (free.target.z-c.position.z)*Math.sin(c.heading))<.204
      if(centered&&!steer&&Math.abs(adjustment)<.06+.065*Math.abs(this.drift)&&c.time-this.lastSteer>.065&&p>.093&&p<.345&&advance+p*stride.Walk>.228) {
        free.anchor.copy(free.target)
        free.locked=true
        fixed.anchor.copy(this.planted)
        fixed.releasePhase=p+.5
        fixed.offset.set(this.planted.x-fixed.raw.x,0,this.planted.z-fixed.raw.z,angleDelta(fixed.raw.yaw,this.planted.yaw))
        this.lead=0
        // This transfer has already resolved the previous command.
        // Fade its prediction instead of aiming the next heel across it.
        this.cutStart=-1
        this.anticipating=false
      } else {
        this.planted.copy(free.target)
        this.lead=-this.lead
        this.stepTime=-1
      }
    }
    return true
  }
  update(c:Controller,dt:number,snap:boolean,look:Look) {
    if(dt<=0&&!snap)return
    const m=c.motion
    // Let the arms open before the fastest part of a turn and keep
    // their clearance through the first step back into the walk.
    if(snap||c.preview)this.turning=this.armRelease=0
    else {
      const loading=m==='Turn'||gait(m)&&(this.lead!==0||Math.abs(c.angular)>4||Math.abs(angleDelta(this.departure,c.desiredHeading))>.72)
      this.armRelease=loading ? .24 : Math.max(0,this.armRelease-dt)
      this.turning=mix(this.turning,smooth(0,.18,this.armRelease),1-Math.exp(-dt/.029))
      if(!this.armRelease&&this.turning<.001)this.turning=0
    }
    const camera=m==='Walk' ? angleDelta(this.requestedYaw,c.desiredHeading) : 0
    // The controller can take several substeps per displayed pose.
    // Read the camera once per pose, independently of direction keys.
    const pan=angleDelta(this.lastOrbit,c.orbit)
    this.lastOrbit=c.orbit
    this.arcRate=snap||c.braking||m!=='Walk'||this.previous!=='Walk' ? 0 :
      mix(this.arcRate,clamp(pan/dt,-10,10),1-Math.exp(-dt/.033))
    const rolling=Math.abs(camera)>dt*3.5&&camera*this.pan>0
    this.pan=!snap&&Math.abs(camera)>dt*3.5 ? camera : 0
    // A smooth camera pan should preserve the stride rhythm. Hand over
    // to deliberate stepping only on a cut, a stop or an authored event.
    const fromWalk=this.previous==='Walk'
    // A diagonal input during a measured arc rotates the movement axis.
    // Remove that component before estimating motion of the camera itself.
    const crossing=this.levelWalk&&this.steady>.25&&Math.abs(this.drift)>.95&&
      Math.abs(camera)>dt*5.4&&Math.abs(camera-this.drift*dt)<1.14&&Math.abs(camera)<1.3
    const continuous=fromWalk&&(Math.abs(camera)<dt*5.4||crossing)
    if(crossing){
      const turn=camera-this.drift*dt
      this.requestedYaw+=turn
      this.pathYaw+=turn
    }
    const opening=!(this.blocked&&this.age<.485)&&!fromWalk&&(!this.previous||this.previous==='Idle')&&Math.abs(angleDelta(this.departure,c.desiredHeading))<.91
    const coasting=fromWalk&&this.levelWalk&&(this.legs[0].swinging||this.legs[1].swinging)&&c.braking
    const walking=m==='Walk'&&!snap&&(!c.braking||coasting)&&!c.preview
    this.steady=walking&&continuous&&Math.abs(camera)<=4.3*dt ? this.steady+dt : 0
    if(!walking)this.levelWalk=false
    else if(opening)this.levelWalk=true
    else if(!continuous)this.levelWalk=false
    else if(this.age>.35&&!this.anticipating&&this.cutStart<0&&!this.lead&&!this.leadAge&&
      this.cutWeight===0&&Math.abs(angleDelta(this.departure,c.desiredHeading))<.2)this.levelWalk=true
    else if(this.steady>.33&&Math.abs(camera)>.76*dt&&this.cutStart<0&&!this.anticipating&&this.cutWeight===0)this.levelWalk=true
    this.drift=this.levelWalk&&continuous ? mix(this.drift,crossing ? this.drift : camera/dt,1-Math.exp(-dt/.085)) : 0
    this.trackHeading(c,dt,snap)
    if(snap||!this.previous) {
      this.previous=m
      this.age=Infinity
      for(const leg of this.legs) {
        leg.resetSupport()
        leg.locked=false
        leg.liftTime=-1
        leg.releasePhase=0
        leg.redirect=false
        leg.offset.set(0,0,0,0)
      }
      if(m==='Dodge')c.dodgeLanding(this.landing)
      this.leavingTurn=this.receiving=this.gather=this.blocked=this.stopping=this.firstStep=false
    } else if(this.previous!==m)this.begin(c)
    else if(this.stopping&&!c.braking) {
      // Walk can resume halfway through the braking step without changing
      // the clip. Release its temporary support in the same way as a turn.
      this.stopping=false
      for(const leg of this.legs) {
        leg.start.copy(leg.last)
        leg.liftTime=c.time
        leg.redirect=false
        leg.locked=false
      }
    }
    this.age+=dt
    const blend=blendTime(m)
    // Allow the pelvis to recover after the final blocked footfall.
    const walk=m==='Walk'||this.collect||this.blocked&&(this.age<.34||this.drop>0)
    // Fade the knee bend plane in both directions. The ankle stays
    // planted while steering hands the stride back to the walking arc.
    const bend=this.levelWalk ? 1 : 0
    this.bendGuide=snap||m!=='Walk' ? 0 : !fromWalk ? bend :
      mix(bend,this.bendGuide,Math.exp(-dt/.035))
    if(Math.abs(this.bendGuide-bend)<.001)this.bendGuide=bend
    // Resolve the receiving foot first. The trailing foot must know about
    // a redirection in this sample before deciding whether it can lift.
    const switching=this.switchFeet(c,dt,snap,look,rolling)
    const sprint=!snap&&m==='Run'&&Math.abs(angleDelta(this.departure,c.heading))>4*dt
    this.runSwing=sprint ? mix(this.runSwing,1,1-Math.exp(-dt/.029))
      : snap||m!=='Run' ? 0 : this.runSwing*Math.exp(-dt/.041)
    const runCut=m==='Run'&&this.age<blend&&(Math.abs(this.turn)>.56||
      Math.abs(angleDelta(this.legs[this.support>0 ? 0 : 1].anchor.yaw,c.heading))>.47)
    const stopTurn=m==='Stop'&&this.collect&&this.age<.35
      ? angleDelta(c.heading,this.legs[this.support>0?0:1].anchor.yaw) : 0
    if(Math.abs(stopTurn)>1.42) {
      const share=stopTurn-clamp(stopTurn,-1.42,1.42)
      this.rotateHips(share*smooth(0,.104,this.age)*smooth(.29,.192,this.age))
    }
    if(!switching)for(const leg of this.legs){
      leg.sample(look)
      // A seek has no preceding contact. Seed support from the new pose,
      // not the last toe that happened to be loaded before the seek.
      if(snap)leg.last.copy(leg.raw)
    }
    const next=m==='Walk'&&c.phase>=.5&&this.changedAt===c.time ? 1 : 0
    if(!switching)for(let i=0;i<2;i++) {
      const leg=this.legs[(i+next)&1]
      if(gait(m))this.stride(leg,c,blend,dt)
      else if((m==='Stop'||this.blocked)&&this.age<(this.gather ? .485 : .34))this.brake(leg)
      else if(m==='Dodge'&&leg.side<0&&c.phase>.45)this.land(leg,c)
      else if((m==='Turn'||m==='Dodge')&&c.phase<.475&&this.age<.36)this.pivot(leg,c,blend)
      if((m==='Turn'||m==='Dodge')&&c.phase>.55)this.settle(leg,c)
    }
    // Compare a stored footprint with the heading of that same sample.
    // At lower update rates the body may have turned before this solve.
    this.departure=c.heading
    const guiding=!switching&&walk&&this.age>blend&&!this.stopping
    const delay=guiding ? this.guideSwing(c.phase) : 0
    if(!switching&&(this.cutWeight>0||this.anticipating))for(const leg of this.legs) {
      if(!leg.locked&&leg.liftTime<0)this.guideLanding(leg,c,(c.phase+(leg.side>0 ? 0 : .5))%1,dt)
    }
    if(guiding)this.clearToe(c.phase,delay)
    const starting=m==='Walk'&&!switching&&(this.leadAge>0||this.anticipating&&this.age<.366)
    if(m==='Turn'&&c.phase<.36||runCut||this.runSwing>.018||starting)this.split(c,runCut)
    // A new command halfway through a swing takes the current position
    // over to the incoming goal before that boot can be planted again.
    for(const leg of this.legs){
      if(!snap&&!c.preview&&!this.levelWalk&&!switching&&m==='Walk'&&!this.stopping){
        if(leg.swinging&&leg.endTime<0){
          leg.startArc.copy(leg.last)
          leg.endTime=c.time-dt
          const phase=(c.phase+(leg.side>0 ? 0 : .5))%1
          leg.endSpan=clamp(.969-phase,dt,.088)
        }
        if(leg.endTime>=0){
          const u=(c.time-leg.endTime)/leg.endSpan
          if(u>=1||leg.target.y<.003||leg.locked&&leg.last.y<.003)leg.endTime=-1
          else leg.target.between(leg.startArc,leg.target,smooth(0,1,u))
        }
        leg.swinging=false
      }else{
        leg.endTime=-1
        if(this.levelWalk&&!switching)this.follow(c,leg,dt)
        else leg.swinging=false
      }
    }
    if(m==='Turn'&&c.phase>.105&&c.phase<.805){
      const [free,fixed]=this.legs
      const w=.58*smooth(.105,.29,c.phase)*smooth(.805,.7,c.phase)
      free.target.x+=fixed.offset.x*w
      free.target.z+=fixed.offset.z*w
    }
    this.leadAge=switching ? .20 : snap||m!=='Walk'?0:Math.max(0,this.leadAge-dt)
    // Follow a long plant with a small weight shift. Both IK chains see
    // the opposite translation so neither support point drifts.
    if(walk&&!switching&&this.cutWeight>0){
      const front=c.phase<.5 ? 0 : 1
      const lead=this.legs[front],rear=this.legs[1-front]
      // A heel that is still lightly loaded can lag behind a pivot. Let
      // it release once its partner has accepted the new support.
      if(rear.locked&&lead.last.y<.001&&lead.target.y<.001&&rear.target.y<.015){
        const excess=Math.abs(angleDelta(rear.raw.yaw,rear.target.yaw))
        rear.target.y=Math.max(rear.target.y,.015*smooth(1.5,1.68,excess))
      }
    }
    const stretched=walk&&this.drop>.035&&(this.legs[0].redirect||this.legs[1].redirect)
    const angled=!switching&&m==='Walk'&&this.cutWeight>0
    let pressure=0
    if(this.leadAge>0||stretched||angled) {
      let x=0,z=0
      for(const leg of this.legs) {
        const dx=leg.target.x-c.position.x,dz=leg.target.z-c.position.z
        const radius=Math.hypot(dx,dz)
        const follow=.073*smooth(.274,.425,radius)*smooth(.065,.006,leg.target.y)/Math.max(.25,radius)
        // Near toe-off an angled, extended support can run out of reach
        // even at the lowest hip height. Anticipate it from the heel line.
        const load=this.leadAge>0||stretched ? follow : radius<=.432||!follow ? 0 :
          follow*smooth(.432,.568,radius)*smooth(.94,1.25,Math.abs(angleDelta(leg.target.yaw,c.heading)))
        // An extended leg can keep bearing weight after its heading
        // straightens. Follow the actual heel roll within the same limit.
        const roll=angled&&leg.heelRise ? smooth(0,.05,leg.heelRise)*smooth(.25,.375,radius) : 0
        let support=Math.max(load,follow*roll)
        // A turn can leave the outside shoe far behind as its heel lowers.
        // Keep weight over the loaded tread until the other foot takes it.
        if(switching&&leg.locked&&radius>.36) {
          const load=smooth(.36,.50,radius)*smooth(.75*blend,blend,this.age)
          pressure=Math.max(pressure,load)
          support+=(this.orbiting ? .070 : .035)*load/radius
        }
        x+=dx*support
        z+=dz*support
      }
      const w=1-Math.exp(-dt/.042),k=stretched||angled ? 1 : smooth(0,.17,this.leadAge)
      this.leanX=mix(this.leanX,x,w)*k
      this.leanZ=mix(this.leanZ,z,w)*k
    }else if(m==='Walk'&&!snap&&Math.abs(this.leanX)+Math.abs(this.leanZ)>.0001) {
      const settle=Math.exp(-dt/.04)
      this.leanX*=settle
      this.leanZ*=settle
    }else this.leanX=this.leanZ=0
    if(!switching&&m==='Walk'&&!snap&&!c.preview&&!this.stopping)for(const leg of this.legs){
      if(leg.swinging||leg.liftTime>=0||leg.target.y<=.001)continue
      const phase=(c.phase+(leg.side<0?.5:0))%1
      const begin=Math.max(.574,leg.releasePhase)
      if(phase>begin&&phase<.996&&begin<.92){
        const rise=Math.sin(Math.PI*(phase-begin)/(.996-begin))
        const w=smooth(.001,.009,leg.target.y)*smooth(.2,.12,this.leadAge)*smooth(.6*blend,blend,this.age)
        leg.target.y=Math.max(leg.target.y,(.064*rise*(2-rise))*w)
      }
    }
    if(m==='Run'&&this.runSwing>.01)for(const leg of this.legs){
      // The rear boot is landing from the pivot, not lifting into a swing.
      if(this.leavingTurn&&leg.side<0&&this.age<.04)continue
      const y=leg.target.y
      if(y>.002&&y<.095)leg.target.y+=this.runSwing*.03*smooth(.002,.023,y)*smooth(.095,.045,y)
    }
    this.level=switching ? Math.min(1,this.level+dt/.096) : snap||!walk ? 0 : Math.max(0,this.level-dt/.14)
    if(this.level)for(const leg of this.legs)leg.level(look,smooth(0,1,this.level))
    for(const leg of this.legs)leg.plan(walk||m==='Run',this.leanX,this.leanZ)
    // Both legs see the same hip shift. Meet the contact immediately and
    // return the weight gradually; a clip change already carries the last
    // pelvis pose in the mixer's crossfade.
    if(!walk||snap)this.drop=0
    if(walk) {
      const p=c.phase, guided=this.cutWeight>0
      // Share the existing heel approach with a redirected first step
      // and the walk phase of braking, before the tread reaches the floor.
      const braking=m==='Stop'&&this.age<receiveTime||!switching&&this.stopping&&m==='Walk'
      const firstContact=!switching&&!this.levelWalk&&this.firstStep&&m==='Walk'&&this.age<blend
      // A blocked step can reach its new support near full extension.
      // Ease into that support before the last millimetre of clearance.
      const landing=this.blocked&&this.age<.485||switching&&this.stepTime>=0&&c.time-this.stepTime>.5*this.interval
      // Allow a small amount of flexion even on the outside leg, where
      // the pelvis travels farther when walking around a bend.
      const reserve=this.levelWalk&&!switching ? .0043*this.bendGuide : 0
      const support=Math.max(
        this.legs[0].supportDrop(firstContact||guided&&p>.85||braking&&this.support>0,landing&&!this.legs[0].locked,reserve),
        this.legs[1].supportDrop(guided&&p>.35&&p<.5||braking&&this.support<0,landing&&!this.legs[1].locked,reserve),
      )
      this.drop=Math.min(maxDrop,Math.max(support,this.drop*Math.exp(-dt*(11-7*pressure))))
      if(this.drop<.000005)this.drop=0
    }
    // Estimate knee spacing along the new heading. The ankle midpoint
    // underestimates flexion in swing, so subtract the authored knee lead.
    // Only swivel the bend planes. Hip height, toe roll and anchors stay put.
    let bias=0, urgency=0
    if(walk&&(switching||this.cutWeight>0||this.anticipating||this.collect)) {
      const l=this.legs[0].target,r=this.legs[1].target
      const yaw=switching?this.direction:c.heading+.72*angleDelta(c.heading,c.desiredHeading)
      const dx=l.x-r.x,dz=l.z-r.z,co=Math.cos(yaw),si=Math.sin(yaw)
      const side=dx*co-dz*si,forward=dx*si+dz*co
      const opposed=.5*forward-.17*Math.sin(2*Math.PI*c.phase)
      const turn=this.anticipating
        ? .45*smooth(.035,.24,this.age)
        : mix(.25,1,smooth(0,.035,c.time-this.cutStart))
      const step=turn*mix(.38,1,smooth(.33,.145,Math.abs(opposed)))
      urgency=smooth(-.07,-.3,side)*step
      // When a diagonal cut leaves two footprints on opposite sides of
      // the new heading, open the shins until the rear boot clears.
      const crossed=!switching&&m==='Walk'&&this.cutWeight>0
        ? smooth(-.18,-.28,side)*smooth(.46,.285,Math.abs(forward))*smooth(.009,.081,c.time-this.changedAt) : 0
      // The narrower walk can leave the back shin inside the new line
      // of travel. Start opening the knee plane before the legs pass.
      // Keep each tread anchored and ease out as the lanes separate.
      const overlap=this.anticipating ? smooth(.04,-.125,side) : 0
      const pass=smooth(.7+.15*overlap,.5+.064*overlap,Math.abs(forward))
      bias=(.72+.45*overlap+.56*crossed)*step*smooth(.28,-.13,side)*pass
    }
    this.kneeOpening=walk&&!snap ? mix(this.kneeOpening,bias,1-Math.exp(-dt/mix(.08,.035,urgency))) : 0
    if(this.leadAge>0)this.kneeOpening*=1-.89*smooth(0,.16,this.leadAge)
    if(runCut)this.kneeOpening=mix(.315*this.runSwing,.44*smooth(0,.056,this.age),smooth(blend,.095,this.age))
    else if(this.runSwing>.01)this.kneeOpening=.315*this.runSwing
    if(this.stopping){
      // A crossing brake can leave one knee almost straight. Open the
      // free side as the leg folds, sharing the correction across both hips.
      const tread=this.legs[this.support>0 ? 0 : 1].anchor
      const side=(tread.x-c.position.x)*Math.cos(c.heading)-(tread.z-c.position.z)*Math.sin(c.heading)
      this.kneeOpening=.146*smooth(-.024,-.143,side*this.support)*smooth(0,.077,this.age)
    }
    if(Math.abs(stopTurn)>1.27) {
      this.kneeOpening+=.105*smooth(.06,.153,this.age)*smooth(.301,.213,this.age)
      const strength=smooth(.035,.143,this.age)*smooth(.35,.244,this.age)
      this.lane.set(Math.cos(c.heading),strength,-Math.sin(c.heading))
    }else if(this.leadAge>0){
      const facing=switching?this.direction:c.heading
      this.lane.set(Math.cos(facing),smooth(0,.15,this.leadAge),-Math.sin(facing))
    }else this.lane.y=0
    const turning=m==='Run' ? this.turning : switching ? 1 : this.bendGuide
    if(turning>0){
      this.legs[0].socket.subtractToRef(this.legs[1].socket,this.lateral)
      this.lateral.normalize()
      this.lateral.y=turning
    }else this.lateral.y=0
    // Only a straight stride needs the narrow knee line. Use the
    // filtered camera yaw rate to release it gradually around a curve.
    const inset=.012+.025*this.bendGuide*(1-smooth(.25,2.1,Math.abs(this.drift)))
    for(let i=0;i<2;i++)this.legs[i].solve(this.drop,walk,this.kneeOpening,dt,this.legs[1-i].target.y,look,this.lane,m,this.lateral,this.bendGuide,inset)
    if(this.drop||this.leanX||this.leanZ) {
      if(this.leanX||this.leanZ){
        const co=Math.cos(c.heading),si=Math.sin(c.heading)
        this.side.scaleAndAddToRef(this.leanX*co-this.leanZ*si,this.pelvis.position)
        this.forward.scaleAndAddToRef(this.leanX*si+this.leanZ*co,this.pelvis.position)
      }
      this.up.scaleAndAddToRef(-this.drop,this.pelvis.position)
      this.actor.optics.update()
    }
    // A long rear sprint stride cannot bear the next walking step.
    // Measure the actual sole instead of inferring contact from clip time.
    c.canTransfer=false
    if(gait(m)){
      const run=m==='Run'
      const x=run ? Math.sin(c.heading) : 0, z=run ? Math.cos(c.heading) : 0
      for(const leg of this.legs){
        const point=leg.last
        if(point.y<=.003&&(!run||(point.x-c.position.x)*x+(point.z-c.position.z)*z>-.276)){
          c.canTransfer=true
          break
        }
      }
    }
  }
}
