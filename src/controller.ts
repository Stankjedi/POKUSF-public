import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { angleDelta, clamp, dodgeRange, dodgeTravel, duration, smooth, stride, turnAmount, type Mode, type Motion, type Pose } from './movement'

export interface Obstacle {
  x:number
  z:number
  halfX:number
  halfZ:number
  height:number
}
const radius = .49
const home = -4.7
// End a demonstration pass on a complete stride in both directions.
const lane = {Walk:stride.Walk*7,Run:stride.Run*3,Dodge:dodgeRange*4}
const pi = Math.PI

function constrain(pos: Vector3, obstacles: readonly Obstacle[]) {
  pos.x = clamp(pos.x,-10+radius,10-radius)
  pos.z = clamp(pos.z,-8+radius,8-radius)
  for (const box of obstacles) {
    const x = pos.x - box.x, z = pos.z - box.z
    const dx = x-clamp(x,-box.halfX,box.halfX)
    const dz = z-clamp(z,-box.halfZ,box.halfZ)
    const len2 = dx*dx+dz*dz
    if (len2 >= radius*radius) continue
    if (len2>1e-10) {
      const k = radius/Math.sqrt(len2)-1
      pos.x += dx*k
      pos.z += dz*k
    } else if (box.halfX-Math.abs(x)<box.halfZ-Math.abs(z)) {
      pos.x=box.x+Math.sign(x||1)*(box.halfX+radius)
    } else {
      pos.z=box.z+Math.sign(z||1)*(box.halfZ+radius)
    }
  }
}

export interface Input {
  forward: number
  right: number
  run: boolean
  evade: boolean
}

export class Controller implements Pose {
  readonly position = new Vector3(0,0,home)
  mode: Mode = 'Play'
  motion: Motion = 'Idle'
  phase = 0
  intro = true
  preview = false
  time = 0
  introClock = 0
  orbit = 0
  heading = 0
  desiredHeading = 0
  angular = 0
  braking = false
  speed = 0
  walk = 0
  run = 0
  private gait = 0
  private moveSpeed = 0
  private event: 'Turn'|'Dodge' | null = null
  private eventTime = 0
  private eventFrom = 0
  private eventYaw = 0
  private eventStart = new Vector3()
  private previousInput=0
  private commandTime=-1
  private previousTurn=0
  private sweepSign=0
  private reverse=false
  // Grounding publishes the last solved support after each rendered pose.
  // Controller substeps share it until the next two-leg solve.
  canTransfer=true
  private ready=0
  private release=0
  private stopTime = 1
  private previewTime = 0
  private route = 0
  private pauseAfter = 0
  private cooldown = 0
  private prevMotion: Motion = 'Idle'

  constructor(private obstacles: readonly Obstacle[]) {}

  private clearSteering() {
    this.previousInput=this.previousTurn=this.sweepSign=this.ready=this.release=0
    this.commandTime=-1
    this.reverse=false
    this.canTransfer=true
  }

  public select(mode: Mode, intro = false) {
    this.event=null
    this.clearSteering()
    this.time = this.phase = this.pauseAfter = this.gait = this.eventTime = this.cooldown = this.previewTime = 0
    // Preview clips begin at full weight. Give the hem guides that same
    // initial condition, including the first frame before the next tick.
    this.walk = Number(mode==='Walk')
    this.run = Number(mode==='Run')
    this.speed = this.moveSpeed = this.angular = 0
    this.introClock = 0
    this.braking=false
    this.stopTime = 1
    this.route = 0
    this.mode=mode
    this.preview = mode !== 'Play'
    this.intro = intro
    this.motion = intro ? 'Smile' : mode === 'Play' ? 'Idle' : mode
    this.prevMotion = this.motion
    this.position.set(0,0,home)
    this.heading=this.desiredHeading=0
    if (mode==='Turn') this.begin('Turn',pi)
    if (mode==='Dodge') this.begin('Dodge',0)
  }

  public takeControl() {
    if (this.intro) this.select('Play')
    else if (this.preview) {
      this.clearSteering()
      this.preview = false
      this.mode = 'Play'
      if (this.event) this.event = null
      this.moveSpeed=0
      this.stopTime=1
    }
  }

  // Retain the current pass and travel direction on a looping lane.
  rewindPreview(){
    const mode=this.mode
    if(mode==='Play')return
    const moving=mode==='Walk'||mode==='Run'||mode==='Dodge'
    // During the automatic U-turn the slider still refers to the last
    // completed action. Its final key is at this end of the lane.
    const turning=moving&&!this.route&&this.motion!==mode
    const heading=mode==='Turn'||turning?this.eventFrom:this.heading
    let origin=0
    if(turning)origin=lane[mode]-(mode==='Dodge'?dodgeRange:stride[mode])
    else if(mode==='Walk'||mode==='Run'){
      const span=stride[mode]
      origin=clamp(Math.round(this.route/span-this.phase)*span,0,lane[mode]-span)
    }else if(mode==='Dodge')origin=Math.max(0,this.route-(this.event?0:dodgeRange))
    this.select(mode)
    this.heading=this.desiredHeading=heading
    this.route=origin
    if(moving)
      this.position.z=home+(Math.cos(heading)<0?lane[mode]-origin:origin)
    if(mode==='Turn')this.begin('Turn',pi)
    if(mode==='Dodge')this.begin('Dodge',heading)
  }

  private begin(type: 'Turn'|'Dodge', yaw: number) {
    this.clearSteering()
    this.event=type
    this.eventTime=0
    this.eventFrom=this.heading
    this.eventYaw=yaw
    this.eventStart.copyFrom(this.position)
    this.gait=0
    this.moveSpeed=0
    this.stopTime=1.
    if (type==='Dodge') this.cooldown=duration.Dodge+.09
  }

  private advanceEvent(dt: number) {
    const motion = this.event!
    this.eventTime+=dt
    this.motion=motion
    const p=this.phase=clamp(this.eventTime/duration[motion])
    if (motion==='Turn') {
      this.heading=this.eventFrom+this.eventYaw*turnAmount(p)
    } else {
      this.heading=this.eventFrom+(this.eventYaw-this.eventFrom)*smooth(0,.235,p)
      const travel=dodgeTravel(p)
      const x=this.eventStart.x+Math.sin(this.eventYaw)*travel
      const z=this.eventStart.z+Math.cos(this.eventYaw)*travel
      // Correct the origin after contact. This prevents a blocked dodge from
      // storing unused distance and popping to the other side of a corner.
      this.position.set(x,0,z)
      constrain(this.position,this.obstacles)
      this.eventStart.x+=this.position.x-x
      this.eventStart.z+=this.position.z-z
    }
    if (p>=1) {
      this.event = null
      if (this.preview) this.pauseAfter=motion==='Dodge' ? .42 : .22
      if (motion === 'Dodge' && this.preview) this.route+=dodgeRange
    }
  }

  // Predict the remaining dash with the same contact projection as travel.
  // Sampling the path also catches low obstacles before the destination.
  dodgeLanding(out:Vector3) {
    const distance=dodgeRange-dodgeTravel(this.phase)
    const n=Math.max(1,Math.ceil(distance/.08))
    const dx=Math.sin(this.eventYaw)*distance/n, dz=Math.cos(this.eventYaw)*distance/n
    out.copyFrom(this.position)
    for(let i=0;i<n;i++) {
      out.x+=dx
      out.z+=dz
      constrain(out,this.obstacles)
    }
    return this.eventYaw
  }

  private travel(motion: 'Walk'|'Run', meters: number, direction=this.heading) {
    const oldX=this.position.x, oldZ=this.position.z
    this.position.x+=Math.sin(direction)*meters
    this.position.z+=Math.cos(direction)*meters
    constrain(this.position,this.obstacles)
    const delta=Math.hypot(this.position.x-oldX,this.position.z-oldZ)
    this.gait=(this.gait+delta/stride[motion])%1
    if (delta<.000015 && meters>.00004) {
      // A blocked gait is already braking in world space. Releasing the
      // key here must not start another braking step from the captured pose.
      this.stopTime=1
      this.moveSpeed=Math.min(this.moveSpeed,stride.Walk)
      this.gait=0
      this.motion='Idle'
      this.phase=(this.time/duration.Idle)%1
    } else {
      this.motion=motion
      this.phase=this.gait
    }
    return delta
  }

  private demo(dt: number) {
    const m = this.mode as Motion
    if (this.pauseAfter>0) {
      this.pauseAfter=Math.max(0,this.pauseAfter-dt)
      this.motion='Idle'
      this.phase=0
    } else if (m==='Turn'||m==='Walk'||m==='Run'||m==='Dodge') {
      // The automatic lane stays clear of furniture. Each turn happens on a
      // planted foot, so inspection can be left running without teleporting.
      if (m==='Turn'||this.route>=lane[m]-.0001) {
        this.route=0
        this.begin('Turn',pi)
        this.advanceEvent(dt)
      } else if (m==='Dodge') {
        this.begin('Dodge',this.heading)
        this.advanceEvent(dt)
      } else {
        const d = Math.min(lane[m]-this.route,dt*stride[m]/duration[m])
        this.route+=this.travel(m,d)
        if(this.route>=lane[m]-.0001)this.phase=1
      }
    } else {
      this.previewTime=(this.previewTime+dt)%duration[m]
      this.motion=m
      this.phase=this.previewTime/duration[m]
    }
  }

  step(dt: number, input: Input, orbit: number) {
    if (dt<=0) return
    this.orbit=orbit
    const oldX=this.position.x,oldZ=this.position.z,oldHeading=this.heading
    this.time+=dt
    this.cooldown=Math.max(0,this.cooldown-dt)
    this.prevMotion=this.motion
    if (this.intro) {
      this.introClock+=dt
      this.motion=this.introClock<2.08 ? 'Smile' : 'Idle'
      this.phase=this.motion==='Smile' ? this.introClock/3 : (this.introClock-2.08)/4
      if (this.introClock>=4.95) this.intro=false
    } else {
      const inputActive=input.forward!==0 || input.right!==0
      const yaw = inputActive ? orbit + Math.atan2(input.right,-input.forward) : this.heading
      // Reverse the command while the pivot still loads its support.
      // Capture the current pose and let the new stride resume as soon
      // as the first step has taken the weight.
      if (this.event==='Turn'&&!this.preview&&inputActive&&this.eventTime>=.13&&this.eventTime<.416&&
          Math.abs(angleDelta(this.eventFrom,yaw))<1.08) this.event=null
      this.desiredHeading = this.preview||this.event ? this.heading : yaw
      const diff=angleDelta(this.heading,yaw)
      // Consecutive turns in one direction can lap the body. Keep following
      // the user's arc through the angle branch cut without restarting the
      // planted half-turn animation on every change of key.
      if(inputActive){
        const last=angleDelta(this.previousInput,yaw)
        if(this.commandTime<0||Math.abs(last)>.28){
          const span=this.time-this.commandTime
          const around=this.commandTime>=0&&last*this.previousTurn>0&&Math.abs(last)<2.22&&Math.abs(this.previousTurn)<2.22
          this.sweepSign=around&&span<.205 ? Math.sign(last) : 0
          this.reverse=this.commandTime>=0&&span<.19&&Math.abs(last)>2.64
          this.previousTurn=this.commandTime<0?0:last
          this.commandTime=this.time
        }
        this.previousInput=yaw
      }
      if(this.time-this.commandTime>.20)this.sweepSign=0
      const rapid=Math.abs(this.sweepSign)*smooth(.2,.105,this.time-this.commandTime)
      // Reserve the authored planted pivot for a reversal after a straight
      // approach. Overlapping opposite keys can briefly cancel both axes.
      const deliberate=this.ready>.46
      this.release=inputActive ? 0 : this.release+dt
      const exchanging=!inputActive&&this.release<.055&&(this.prevMotion==='Walk'||this.prevMotion==='Run')
      // Preserve a completed approach across a brief key-up or a chord.
      // These ticks have no net input. They must never arm a new turn.
      if(!exchanging)this.ready=inputActive&&Math.abs(diff)<.34&&!this.event&&this.moveSpeed>1.15 ? this.ready+dt : 0
      if (!this.preview && input.evade && !this.cooldown) this.begin('Dodge',this.heading+diff)
      if (this.event) this.advanceEvent(dt)
      else if (this.preview) this.demo(dt)
      else if (inputActive && deliberate && Math.abs(diff)>2.44) {
        // Turn is authored for positive yaw only. Leave a small correction for
        // the next step when the user asks for an oblique reversal.
        this.begin('Turn',pi)
        this.advanceEvent(dt)
      } else {
        const speed = inputActive ? input.run ? stride.Run/duration.Run : stride.Walk : 0
        const brakes = inputActive ? 20 : 27
        this.moveSpeed += clamp(speed-this.moveSpeed,-brakes*dt, (input.run?22:13)*dt)
        if(inputActive){
          let error=diff
          if(rapid>.3&&error*this.sweepSign<-.14)error+=2*Math.PI*this.sweepSign
          const limit=(14.8+(9.6-14.8)*rapid)*dt
          this.heading+=clamp(error,-limit,limit)
        }
        if (this.moveSpeed>.005) {
          this.stopTime=0
          const prior=this.prevMotion
          const moving=prior==='Run'||prior==='Walk'
          let m:'Walk'|'Run'=this.moveSpeed>1.71||input.run&&inputActive ? 'Run' : 'Walk'
          // Follow the input velocity immediately, but start the other
          // clip only when one tread can accept the weight.
          if(moving&&m!==prior&&(exchanging||inputActive&&!this.canTransfer))m=prior
          const weight=inputActive?Math.max(.16+(.83-.16)*rapid,Math.cos(diff)):1
          // At an about-face, displacement follows the requested axis,
          // including the decelerating movement between opposite keys.
          // A brief reversal uses equally short steps on either side.
          const direct=this.commandTime>=0&&(Math.abs(this.previousTurn)>2.64||this.previousTurn===0&&this.time-this.commandTime<.15)
          const strideYaw=direct ? this.previousInput : this.heading+rapid*angleDelta(this.heading,yaw)
          const blend=this.reverse ? smooth(.227,.140,this.time-this.commandTime) : 0
          const factor=weight+(.3-weight)*blend
          this.travel(m,this.moveSpeed*dt*factor,strideYaw)
        } else if(exchanging&&this.release-dt>.00001){
          this.motion=this.prevMotion
        } else if (this.stopTime<duration.Stop) {
          this.stopTime+=dt
          this.motion='Stop'
          this.phase=clamp(this.stopTime/duration.Stop)
          this.gait=0
        } else {
          this.motion='Idle'
          this.phase=this.prevMotion==='Idle' ? (this.phase+dt/duration.Idle)%1 : 0
        }
      }
    }
    this.angular=angleDelta(oldHeading,this.heading)/dt
    this.braking=!this.intro && !this.preview && !input.forward && !input.right && !this.event
    this.speed=Math.hypot(this.position.x-oldX,this.position.z-oldZ)/dt
    const k=1.-Math.exp(-dt*24.)
    this.walk+=k*((this.motion==='Walk'?1:0)-this.walk)
    this.run+=k*((this.motion==='Run'?1:0)-this.run)
  }
}
