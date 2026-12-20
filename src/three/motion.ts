import type {AnimationClip,Group,Skeleton,Vector3 as Point} from 'three'
import {Quaternion} from '@babylonjs/core/Maths/math.vector'
import {Controller,type Input,type Obstacle} from '../controller'
import {Dynamics} from '../dynamics'
import {Gaze} from '../gaze'
import {Grounding} from '../ground'
import type {Look} from '../looks'
import {clipRate,Mixer,type Mode} from '../movement'
import {ReferencePose} from '../reference'
import {clipSource} from './motion/clips'
import {PoseRig} from './motion/rig'

/** The existing choreography, contact solver and XPBD chains on a Three.js rig.
 * Construct after rebinding each outfit to the main GLTFLoader skeleton.
 * The input yaw is the orbit camera azimuth, in radians (behind = Math.PI).
 */
export class ThreeMotion {
  readonly actor:PoseRig
  readonly controller:Controller
  readonly motion:Mixer
  readonly grounding:Grounding
  readonly physics:Dynamics
  readonly reference:ReferencePose
  readonly input:Input={forward:0,right:0,run:false,evade:false}
  look:Look='Street'
  hips=0
  legs=0
  loose=true
  tracking=true
  private readonly gaze:Gaze
  private yaw=Math.PI
  private fresh=true
  private aimCut=true

  constructor(readonly root:Group,clips:readonly AnimationClip[],readonly skeleton:Skeleton,obstacles:Obstacle[]=[]){
    const actor=this.actor=new PoseRig(root,skeleton)
    this.controller=new Controller(obstacles)
    this.motion=new Mixer(actor,clipSource(clips,actor.channels))
    this.grounding=new Grounding(actor)
    this.physics=new Dynamics(actor,this.motion)
    this.gaze=new Gaze(actor)
    this.reference=new ReferencePose(actor,this)
  }

  select(mode:Mode,intro=false){
    this.reference.set(false)
    this.input.forward=this.input.right=0
    this.input.run=this.input.evade=false
    this.controller.select(mode,intro)
    this.pose(0,true)
  }

  private sample(dt:number,snap:boolean){
    const c=this.controller,root=this.actor.root
    root.position.copyFrom(c.position)
    Quaternion.RotationYawPitchRollToRef(c.heading,0,0,root.rotationQuaternion)
    this.motion.apply(c,dt,snap)
    this.gaze.orient(c,dt,snap)
    this.grounding.update(c,dt,snap,this.look)
  }

  private finish(dt:number,reset:boolean){
    const c=this.controller
    this.motion.fit(this.look,this.hips,this.legs,this.grounding.turning)
    this.physics.update(c,dt,reset,this.loose)
    this.sync()
  }

  /** Apply the current controller pose when another clock owns movement. */
  pose(dt:number,snap=false){
    const cut=snap||this.fresh
    if(this.reference.active){
      this.reference.fit()
      this.sync()
      return
    }
    if(cut||dt>0)this.sample(dt,cut)
    this.finish(dt,cut)
    this.fresh=false
    // A paused seek can be followed by measure(0) before the camera is
    // ready. Keep the cut pending until the first look-at calculation.
    this.aimCut ||= cut
  }

  /** dt is already scaled for slow motion, and zero means hold the pose. */
  update(dt:number,yaw:number,snap=false){
    this.yaw=yaw
    if(!this.reference.active&&dt>0){
      const n=Math.ceil(dt*90)
      for(let i=0;i<n;i++){
        this.controller.step(dt/n,this.input,yaw)
        this.input.evade=false
      }
    }
    this.pose(dt,snap)
  }

  /** Apply head and cloth adjustments written through actor.nodes. */
  sync(){
    this.actor.optics.update()
    this.actor.sync()
  }

  /** Call once after the orbit camera and the facial proportions are set. */
  aim(camera:Point,eyes:Point,dt:number,room=true){
    if(this.reference.active||dt<=0&&!this.aimCut)return
    this.gaze.apply(this.controller,eyes,camera,dt,this.aimCut,room&&this.tracking)
    this.aimCut=false
    this.actor.syncEyes()
  }

  /** Rebuild the two preceding foot plants and restore cached XPBD checkpoints. */
  seekFrame(frame:number){
    const c=this.controller
    if(c.mode==='Play'||!Number.isFinite(frame))return
    this.reference.set(false)
    const last=this.motion.clips.get(c.mode)!.frames
    const target=Math.min(last,Math.max(0,Math.round(frame)))
    c.rewindPreview()
    const gait=c.motion==='Walk'||c.motion==='Run'
    if(gait)this.sample(0,true)
    const resume=this.physics.restorePreview(c,target)
    for(let i=1;i<=target;i++){
      c.step(i===last?last/clipRate-c.time:1/clipRate,this.input,0)
      if(gait){
        c.phase=i/last
        this.sample(1/clipRate,false)
      }
      if(i>resume)this.physics.stepPreview(c,i)
    }
    c.phase=target/last
    c.time=target/clipRate
    if(!gait)this.sample(0,true)
    this.finish(0,false)
    this.fresh=false
    this.aimCut=true
  }

  stepFrame(direction:1|-1){
    const c=this.controller
    if(c.mode==='Play'){
      if(direction>0){
        this.reference.set(false)
        this.update(1/60,this.yaw)
      }
      return
    }
    const last=this.motion.clips.get(c.mode)!.frames
    const frame=c.motion===c.mode?c.phase*last:last+1
    const next=direction>0?Math.floor(frame+1e-7)+1:Math.ceil(frame-1e-7)-1
    this.seekFrame(next>last?0:next)
  }
}
