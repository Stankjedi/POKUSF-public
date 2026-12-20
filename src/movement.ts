import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { PoseNode, PoseRig } from './three/motion/rig'
import type { Look } from './looks'

export const motions = ['Idle', 'Breathe', 'Gaze', 'Smile', 'Walk', 'Run', 'Turn', 'Dodge', 'Stop', 'Pose', 'Flourish'] as const
export const clipRate = 90
export type Motion = typeof motions[number]
export type Mode = Motion | 'Play'
export const duration: Record<Motion,number> = {
  Idle: 4, Breathe: 4, Gaze: 4, Smile: 3, Walk: 1, Run: 2/3, Turn: .70, Dodge: .70, Stop: .50, Pose: 6, Flourish: 6,
}
export const stride = { Walk: 1.36, Run: 2.9 }
export const dodgeRange = 2.3
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n))
export const smooth = (a: number, b: number, t: number) => {
  const u = clamp((t-a)/(b-a))
  return u*u*(3-2*u)
}
// Derivative of smooth, including reversed bounds for fitted falloffs.
export const slope = (a:number,b:number,n:number) => {
  const u=(n-a)/(b-a)
  return u>0&&u<1?6*u*(1-u)/(b-a):0
}
export const mix = (a: number, b: number, p: number) => a+(b-a)*p
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b-a), Math.cos(b-a))
// These curves are shared by root motion and the leg solver, matching
// motion.py's authored pivot and evasion in Blender.
export const dodgeTravel = (phase:number) => dodgeRange*smooth(.04,.90,phase)
export const turnAmount = (phase:number) => smooth(.10,.86,phase)
export function blendTime(motion:Motion) {
  return motion==='Dodge' ? .124 : motion==='Turn' ? .142 :
    motion==='Stop' ? .173 : motion==='Run' ? .156 : motion==='Walk' ? .183 : .225
}

export interface MotionSamples {
  frames: number
  position: Vector3[]
  spins: Quaternion[][]
  facial: Record<string, number[]>
}

const channels=['Blink.L','Blink.R','Smile','Brow','Inhale','Focus'] as const

function node(actor: PoseRig, name: string) {
  const n = actor.nodes.get(name)
  if (!n) throw new Error('리그에서 관절을 찾을 수 없습니다. ' + name)
  return n
}

export interface Pose {
  motion: Motion
  phase: number
  walk: number
  run: number
  time: number
  preview: boolean
  intro: boolean
  speed?: number
  angular?: number
  heading?: number
  desiredHeading?: number
}

// Compose live poses on a single animation clock.
// The outgoing pose is latched once. This also handles reversals mid-blend.
export class Mixer {
  readonly clips = new Map<Motion,MotionSamples>()
  readonly joints: PoseNode[]
  readonly pelvis: PoseNode
  private source: Quaternion[]
  private start = new Vector3()
  private shapes = new Float32Array(channels.length)
  private oldShapes = new Float32Array(channels.length)
  private previous?: Motion
  private age = 0
  private breathPhase=0
  private crossfade = 0
  private focus = Quaternion.Identity()
  private axis = new Vector3()
  private turnLead=0
  private turnBank=0
  private speedMemory=0
  private inertia=0
  private starting=false
  private stepLeft=0
  private stepRight=0
  private readonly spine: {
    joint:PoseNode; base:Quaternion; up:Vector3; forward:Vector3; right:Vector3
    yaw:number; roll:number; pitch:number; transfer:number; trail:number
  }[]
  private counterweight=1
  private hipPass=0
  private launch=false
  private tuck=false
  private elbowRoom=0
  private trailing=0
  private arms: {
    joint:PoseNode; axis:Vector3; sign:number; base:Quaternion
    elbow:PoseNode; bend:Vector3; outside:Vector3; forearm:Quaternion
  }[]
  private eyes: {joint: PoseNode; up: Vector3; right: Vector3}[]
  constructor(private actor: PoseRig, samples: (motion:Motion,joints:readonly PoseNode[])=>MotionSamples) {
    this.pelvis = node(actor,'pelvis')
    this.joints = [...actor.nodes.values()].filter(t =>
      /^(pelvis|spine_|clavicle_|thigh_|calf_|foot_|ball_|upperarm_|lowerarm_|hand_|head$|neck_|gaze_|index_|middle_|ring_|pinky_|thumb_)/.test(t.name))
    this.source = this.joints.map(() => Quaternion.Identity())
    // Orient the upper chain around the same rest axes as the pelvis.
    // The neck leads the rib cage. The head levels out as she banks.
    this.spine=([
      //                 lead   bank   pitch   transfer   trail
      ['spine_01',     .012, -.023,  .40,      .53,        .19],
      ['spine_02',     .018, -.022,  .39,      .37,        .39],
      ['spine_03',     .023, -.018,  .21,      .10,        .42],
      ['neck_01',      .059,  .018, -.37,     -.46,       -.37],
      ['head',         .074,  .032, -.39,     -.36,       -.40],
    ] as const).map(([name,yaw,roll,pitch,transfer,trail])=>{
      const joint=node(actor,name)
      const bind=joint.computeWorldMatrix().getRotationMatrix().invert()
      return {joint,base:joint.rotationQuaternion.clone(),yaw,roll,pitch,transfer,trail,
        right:Vector3.TransformNormal(Vector3.Right(),bind),
        up:Vector3.TransformNormal(Vector3.Up(),bind),
        forward:Vector3.TransformNormal(Vector3.Forward(),bind)}
    })
    this.arms=['l','r'].map((side,i)=>{
      const joint=node(actor,'upperarm_'+side)
      const inverse=joint.computeWorldMatrix().getRotationMatrix().invert()
      const axis=Vector3.TransformNormal(Vector3.Forward(),inverse)
      const elbow=node(actor,'lowerarm_'+side)
      const hinge=elbow.computeWorldMatrix().getRotationMatrix().invert()
      const bend=Vector3.TransformNormal(Vector3.Left(),hinge)
      return {joint,axis,sign:i===0?1:-1,base:joint.rotationQuaternion.clone(),
        elbow,bend,outside:Vector3.TransformNormal(Vector3.Forward(),hinge),
        forearm:elbow.rotationQuaternion.clone()}
    })
    this.eyes = ['l','r'].map(side => {
      const joint = node(actor,'gaze_'+side)
      const q = joint.computeWorldMatrix().getRotationMatrix().invert()
      return {joint, up: Vector3.TransformNormal(Vector3.Up(), q),
        right: Vector3.TransformNormal(Vector3.Right(),q)}
    })
    for (const name of motions) this.clips.set(name, samples(name,this.joints))
  }

  apply(pose: Pose, dt: number, snap = false) {
    const {motion, phase, intro, preview, time} = pose
    const clip = this.clips.get(motion)!
    if (motion !== this.previous || snap) {
      // Neither turning nor outfit clearance belongs in the next blend.
      for(const link of this.spine)link.joint.rotationQuaternion.copyFrom(link.base)
      for(const arm of this.arms) {
        arm.joint.rotationQuaternion.copyFrom(arm.base)
        arm.elbow.rotationQuaternion.copyFrom(arm.forearm)
      }
      for (let i=0; i<this.joints.length; ++i) this.source[i].copyFrom(this.joints[i].rotationQuaternion)
      this.start.copyFrom(this.pelvis.position)
      this.oldShapes.set(this.shapes)
      this.age = 0
      this.crossfade = !this.previous || snap ? 0 : blendTime(motion)
      // Clear the loaded thigh during a walk interrupted by a short tap.
      this.hipPass=preview||snap ? 0 : motion==='Stop'&&this.previous==='Walk' ? .055 :
        motion==='Walk'&&this.previous==='Stop' ? .014 : 0
      this.starting=!preview&&!snap&&motion==='Walk'&&this.previous==='Idle'
      this.launch=!preview&&!snap&&motion==='Run'&&this.previous!=='Walk'
      this.tuck=!preview&&!snap&&motion==='Stop'&&this.previous==='Run'
      this.previous = motion
    }
    this.age += dt
    const blend = this.crossfade > 0 ? smooth(0,this.crossfade,this.age) : 1
    // The forward hand passes the high hip very early when the first
    // step accelerates. On a cancelled run it retraces that arc later.
    const launch=this.launch?smooth(0,.032,this.age)*smooth(.116,.046,this.age):0
    const braking=this.tuck?smooth(.009,.065,this.age)*smooth(.166,.090,this.age):0
    this.elbowRoom=.061*launch+.055*braking
    // Clearance is local to the passage of each hand, including a paused
    // dodge. Keep the narrow neutral shoulder line outside those arcs.
    this.stepLeft=this.starting?.021*smooth(.012,.038,this.age)*smooth(.116,.063,this.age):0
    this.stepRight=motion==='Dodge'?.039*smooth(.134,.218,phase)*smooth(.353,.271,phase):
      this.starting?.019*smooth(.018,.052,this.age)*smooth(.146,.09,this.age):0
    this.trailing=!preview&&motion==='Stop'?
      smooth(.568,.78,phase)*smooth(.976,.837,phase)+.51*smooth(.0,.120,phase)*smooth(.31,.14,phase):0
    const frame = clamp(phase) * clip.frames
    const i = Math.min(clip.frames-1,Math.floor(frame)), t = frame-i
    Vector3.LerpToRef(clip.position[i],clip.position[i+1],t,this.pelvis.position)
    if (blend<1) Vector3.LerpToRef(this.start,this.pelvis.position,blend,this.pelvis.position)
    for (let k=0;k<this.joints.length;++k) {
      const q = this.joints[k].rotationQuaternion
      const data = clip.spins[k]
      Quaternion.SlerpToRef(data[i],data[i+1],t,q)
      if (blend<1) Quaternion.SlerpToRef(this.source[k],q,blend,q)
    }
    if(this.hipPass&&blend<1){
      const right=this.arms[1]
      Quaternion.RotationAxisToRef(right.axis,-4*this.hipPass*blend*(1-blend),this.focus)
      right.joint.rotationQuaternion.multiplyInPlace(this.focus)
    }
    for(const arm of this.arms){
      arm.base.copyFrom(arm.joint.rotationQuaternion)
      arm.forearm.copyFrom(arm.elbow.rotationQuaternion)
    }
    // Read the final controller step, including diagonal key exchanges.
    // Lead with the eyes, then the head and finally the shift of weight.
    const locomotion=motion==='Walk'||motion==='Run'
    const moving=locomotion||motion==='Stop'
    const speed=moving?pose.speed??0:0
    if(snap||preview||intro){
      this.turnLead=this.turnBank=this.inertia=0
      this.speedMemory=speed
    }else{
      this.speedMemory=mix(this.speedMemory,speed,1-Math.exp(-dt*8.1))
      const pitch=moving?clamp(.031*(speed-this.speedMemory),-.043,.054):0
      this.inertia=mix(this.inertia,pitch,1-Math.exp(-dt*17))
      const angular=clamp((pose.angular??0)/5.6,-1,1)
      const ahead=clamp(angleDelta(pose.heading??0,pose.desiredHeading??0),-1,1)
      const lead=locomotion ? .72*angular+.28*ahead : 0
      this.turnLead=mix(this.turnLead,lead,1-Math.exp(-dt*23))
      this.turnBank=mix(this.turnBank,this.turnLead*(.81+.19*pose.run),1-Math.exp(-dt*12.5))
    }
    this.posture(pose,blend)
    // The authored pivot already opens the arms at mid-turn.
    this.counterweight=motion==='Turn'?1-.72*Math.sin(phase*Math.PI)**2:1
    // Use the portable face channels for the directed performances. Live
    // movement has a continuous eye clock, independent of the foot phase.
    const track = (key: string) => {
      const f = clip.facial[key]
      return f ? mix(f[i],f[i+1],t) : 0
    }
    const idle = !intro && !preview
    const pulse = ((time+2.24)%4.63)
    const blink = idle ? (smooth(0,.098,pulse)-smooth(.131,.334,pulse)) : track('Blink.L')
    const offset = idle ? Math.sin(time*1.4)*.008 + Math.sin(6.3*time)*.0028 : 0
    const glance = idle && motion!=='Idle' ? .032*(smooth(1.16,1.26,pulse)-smooth(1.88,2.03,pulse)) : 0
    for (const { joint,up,right } of this.eyes) {
      const q = joint.rotationQuaternion
      const micro = .002*Math.sin(19.2*time)
      this.axis.copyFrom(up)
      Quaternion.RotationAxisToRef(this.axis,offset+glance+micro+.042*this.turnLead,this.focus)
      q.multiplyInPlace(this.focus)
      this.axis.copyFrom(right)
      Quaternion.RotationAxisToRef(this.axis, .06*blink+.008*Math.cos(time*3.1), this.focus)
      q.multiplyInPlace(this.focus)
    }
    const tempo=1.46+pose.run*.34
    this.breathPhase=snap?(preview?time*tempo:0):(this.breathPhase+dt*tempo)%(2*Math.PI)
    const resting=motion==='Idle' || motion==='Breathe'
    const cycle=.5-.5*Math.cos(this.breathPhase)
    const breath = idle ? (resting ? .036+.20*cycle : (.144+.29*pose.run)*cycle+.25*pose.run) : track('Inhale')
    const intent = idle ? .085+.062*Math.sin(time*1.7)+.30*pose.run : track('Focus')
    const rightBlink=idle ? smooth(.007,.105,pulse)-smooth(.136,.34,pulse) : track('Blink.R')
    // Relax the upper lid at rest, then release it when she notices the
    // camera. The keyed smile already lifts the cheeks and lower eyelids.
    // Compose the offsets into the remaining aperture so a blink seals fully.
    const smile=idle && resting ? .073-.042*Math.cos(this.breathPhase-.58)+.016*Math.sin(time*2.67) : track('Smile')
    const notice=intro?smooth(.27,.69,time):1
    const relax=.012+.025*(1-notice)+.007*Math.cos(this.breathPhase)+.041*smile
    this.shapes[0]=blink+(1-blink)*relax
    this.shapes[1]=rightBlink+(1-rightBlink)*relax*.91
    this.shapes[2]=.966*smile
    this.shapes[3]=idle && resting ? .058+.044*Math.sin(this.breathPhase-.41) : track('Brow')
    this.shapes[4]=breath
    this.shapes[5]=intent*(1.-blink)
    for(let j=0;j<channels.length;j++) {
      this.shapes[j]=mix(this.oldShapes[j],this.shapes[j],blend)
      this.actor.setShape(channels[j],this.shapes[j])
    }
    this.actor.optics.update()
  }

  // Preserve the authored pelvis and the solved feet. Transfer weight
  // through the lumbar joints first, keeping the head close to level.
  // Phase follows distance travelled, so a braked step cannot race ahead.
  private posture(pose:Pose,blend:number){
    const {motion,phase}=pose
    let pitch=0,roll=0,twist=0,release=0
    if(motion==='Walk'||motion==='Run'){
      const run=motion==='Run',a=phase*2*Math.PI
      const travel=pose.preview?1:smooth(.06,run?3.85:1.25,pose.speed??1.36)
      const loading=Math.cos(2*a-.82)
      const transfer=Math.sin(a-.39),catchUp=Math.sin(a-.76)
      pitch=travel*((run?.019:.013)*loading+.004*Math.sin(2*a-.97))
      roll=travel*((run?-.012:-.009)*transfer+.004*Math.sin(3*a-.25))
      twist=travel*(run?.030:.021)*catchUp
      release=travel*(run?.009:.006)*Math.sin(2*a-1.03)
    }else if(motion==='Idle'||motion==='Breathe'){
      const settle=phase*2*Math.PI
      const breath=pose.preview?settle:this.breathPhase
      pitch=.007*Math.sin(settle-.52)+.005*Math.cos(breath+.37)
      roll=.012*Math.sin(settle-.69)+.004*Math.sin(2*settle+.65)
      twist=.014*Math.sin(settle+.85)+.006*Math.sin(2*breath-.38)
      release=.006*Math.sin(breath-.92)
    }else if(motion==='Stop'){
      pitch=.019*Math.sin(2*Math.PI*phase)*smooth(1,.41,phase)
      twist=.012*Math.sin(Math.PI*phase)
    }
    const steering=Math.abs(this.turnLead)+Math.abs(this.turnBank)+Math.abs(this.inertia)>.0001
    for(const link of this.spine){
      const q=link.joint.rotationQuaternion
      if(pitch||roll||twist||release){
        // Alternate flexion along the spine. The sternum reaches its
        // crest just after the lumbar curve and settles into the next step.
        Quaternion.RotationAxisToRef(link.right,
          (pitch*link.pitch+release*(link.trail-link.transfer))*blend,this.focus)
        q.multiplyInPlace(this.focus)
        Quaternion.RotationAxisToRef(link.forward,roll*link.transfer*blend,this.focus)
        q.multiplyInPlace(this.focus)
        Quaternion.RotationAxisToRef(link.up,twist*link.trail*blend,this.focus)
        q.multiplyInPlace(this.focus)
      }
      // Latch only the movement into the next transition. Steering and
      // eye contact have their own response time across clip changes.
      link.base.copyFrom(q)
      if(!steering)continue
      const lead=link.yaw<.04?this.turnBank:this.turnLead
      Quaternion.RotationAxisToRef(link.up,link.yaw*lead,this.focus)
      q.multiplyInPlace(this.focus)
      Quaternion.RotationAxisToRef(link.forward,link.roll*this.turnBank,this.focus)
      q.multiplyInPlace(this.focus)
      Quaternion.RotationAxisToRef(link.right,link.pitch*this.inertia,this.focus)
      q.multiplyInPlace(this.focus)
    }
  }

  // The wider pleated skirt and the side train need room below the wrist.
  // Reapply from a clean pose so outfit and shape changes work during pause.
  fit(look:Look,hips=0,legs=0,turning=0) {
    const shape=Math.max(0,.048*hips,.017*legs)
    const balance=smooth(.09,1.,turning)*this.counterweight
    for(const {joint,axis,sign,base,elbow,bend,outside,forearm} of this.arms) {
      const width=look==='Office' ? (sign>0 ? .043 : .076) :
        look==='Daily' ? (sign>0 ? .032 : .052) : look==='Nocturne' ? (sign>0 ? .017 : .024) :
        look==='Mist' ? (sign>0 ? .014 : .010) : 0
      const lead=sign*this.turnLead
      // Share the passing arc between elbow and wrist, fading to the
      // authored arm swing once the hand has cleared the high hip.
      const passing=sign<0?this.elbowRoom:this.trailing*(look==='Daily'?.046:.026)
      const clearance=width+shape+(sign>0?this.stepLeft:this.stepRight)+balance*(.041+.039*Math.max(0,lead))+.71*passing
      if(clearance>0) {
        Quaternion.RotationAxisToRef(axis,sign*clearance,this.focus)
        base.multiplyToRef(this.focus,joint.rotationQuaternion)
      } else joint.rotationQuaternion.copyFrom(base)
      if(balance>0) {
        Quaternion.RotationAxisToRef(bend,balance*(.044+.064*Math.max(0,-lead)),this.focus)
        forearm.multiplyToRef(this.focus,elbow.rotationQuaternion)
      } else elbow.rotationQuaternion.copyFrom(forearm)
      if(passing>0){
        Quaternion.RotationAxisToRef(outside,sign*.64*passing,this.focus)
        elbow.rotationQuaternion.multiplyInPlace(this.focus)
      }
    }
  }
}
