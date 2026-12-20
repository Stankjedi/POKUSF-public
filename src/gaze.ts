import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { PoseRig } from './three/motion/rig'
import type { Controller } from './controller'
import { angleDelta, clamp, smooth } from './movement'

type Point=Readonly<Pick<Vector3,'x'|'y'|'z'>>

/** Eye rotations are solved in the neutral head frame. The modelled corneal
 * surface and its lens rotate together; light and iris are never screen-space. */
export class Gaze {
  private readonly eyes
  private readonly chain
  private readonly command=Vector3.Zero()
  private readonly following=Vector3.Zero()
  private readonly facing=Vector3.Zero()
  private readonly ray=new Vector3()
  private readonly look=new Vector3()
  private readonly target=Quaternion.Identity()
  private readonly spin=Quaternion.Identity()
  private ease=0
  constructor(private model:PoseRig) {
    // Express rotations in the sculpt's axes. Several neck and eye bones
    // have different local bases even in the neutral stance.
    this.chain=([
      ['spine_02',.045,.04],['spine_03',.083,.045],
      ['neck_01',.377,.395],['head',.495,.52],
    ] as const).map(([name,yaw,pitch])=>{
      const bone=model.nodes.get(name)!
      const inv=bone.computeWorldMatrix().getRotationMatrix().invert()
      return {bone,yaw,pitch,up:Vector3.TransformNormal(Vector3.Up(),inv),
        right:Vector3.TransformNormal(Vector3.Right(),inv),forward:Vector3.TransformNormal(Vector3.Forward(),inv)}
    })
    this.eyes=['l','r'].map(side=>{
      const bone=model.nodes.get('gaze_'+side)!
      const inv=bone.computeWorldMatrix().getRotationMatrix().invert()
      return {bone,yaw:0,pitch:0,rest:bone.rotationQuaternion.clone(),
        up:Vector3.TransformNormal(Vector3.Up(),inv),
        right:Vector3.TransformNormal(Vector3.Right(),inv)}
    })
  }

  // Called once on a freshly sampled pose, before hair and jewellery.
  // The eyes can acquire a target immediately. Two short response stages
  // then carry a sustained glance through the neck into the rib cage.
  orient(c:Controller,dt:number,cut:boolean) {
    const {command,following,facing}=this
    if(cut||c.preview){
      command.setAll(0);following.setAll(0);facing.setAll(0)
      return
    }
    const engaged=c.motion==='Idle'&&!c.intro
    if(!engaged)command.setAll(0)
    if(command.lengthSquared()+following.lengthSquared()+facing.lengthSquared()<1e-9)return
    const response=engaged?12.4:18.5
    const decay=Math.exp(-response*dt)
    const trail=response*dt*decay
    facing.set(
      command.x+(facing.x-command.x)*decay+(following.x-command.x)*trail,
      command.y+(facing.y-command.y)*decay+(following.y-command.y)*trail,0)
    Vector3.LerpToRef(following,command,1-decay,following)
    // Disengage when the legs take over. In particular do not carry a
    // portrait pose into an abrupt change of direction.
    const weight=engaged?1:1-smooth(.02,.83,Math.max(c.walk,c.run))
    for(const link of this.chain){
      const q=link.bone.rotationQuaternion
      Quaternion.RotationAxisToRef(link.up,link.yaw*facing.x*weight,this.spin)
      q.multiplyInPlace(this.spin)
      Quaternion.RotationAxisToRef(link.right,link.pitch*facing.y*weight,this.spin)
      q.multiplyInPlace(this.spin)
      Quaternion.RotationAxisToRef(link.forward,-.043*link.yaw*facing.x*weight,this.spin)
      q.multiplyInPlace(this.spin)
    }
  }

  apply(c:Controller, eyes:Point, camera:Point, dt:number, snap:boolean, room:boolean) {
    const directed=c.motion==='Idle' || c.motion==='Breathe' || c.motion==='Smile' || c.mode==='Pose'
    this.ray.set(camera.x-eyes.x,camera.y-eyes.y,camera.z-eyes.z)
    Vector3.TransformNormalToRef(this.ray,this.model.optics.worldToSculpt,this.look)
    const horizontal=Math.hypot(this.ray.x,this.ray.z)
    const yaw=angleDelta(c.heading,Math.atan2(this.ray.x,this.ray.z))
    const pitch=Math.atan2(-this.ray.y,horizontal)
    const azimuth=Math.abs(yaw)
    const attention=smooth(1.71,1.04,azimuth)*smooth(1.04,.52,Math.abs(pitch))
    const live=room&&!c.preview&&!c.intro&&c.motion==='Idle'
    // A short glance is largely ocular. For a longer one keep the pupils
    // within the aperture, leaving room for convergence at portrait range.
    const turn=yaw*(.31+.435*smooth(.075,.61,azimuth))
    const nod=pitch*(.28+.34*smooth(.04,.34,Math.abs(pitch)))
    if(live)this.command.set(attention*clamp(turn,-.715,.715),attention*clamp(nod,-.181,.198),0)
    else this.command.setAll(0)
    const alignment=this.look.z/Math.max(.001,this.look.length())
    const front=live?attention*smooth(.02,.68,alignment):smooth(.71,.95,alignment)
    const t=c.time
    // Hold the initial eye line. Release the lens as the camera orbits
    // behind the shoulder, leaving authored side-glances untouched.
    const focus=room&&directed ? front*(c.intro ? 1-smooth(1.82,2.48,t) : 1) : 0
    const a=snap ? 1 : 1-Math.exp(-18*dt)
    this.ease+=a*(focus-this.ease)
    if(this.ease<.001){
      for(const eye of this.eyes)eye.yaw=eye.pitch=0
      return
    }
    const cycle=t%5.81
    const fixA=smooth(1.17,1.25,cycle)-smooth(1.62,1.70,cycle)
    const fixB=smooth(3.63,3.71,cycle)-smooth(4.19,4.29,cycle)
    const shift=.002*Math.sin(2.7*t)+.006*fixA-.007*fixB
    const response=snap ? 1 : 1-Math.exp(-29*dt)
    for(const eye of this.eyes){
      // Intersect the optical axes at the lens using each pivot's true
      // position. The head-size controls and approach distance can both
      // change the angle between the eyes.
      const p=eye.bone.getAbsolutePosition()
      this.ray.set(camera.x-p.x,camera.y-p.y,camera.z-p.z)
      Vector3.TransformNormalToRef(this.ray,this.model.optics.worldToSculpt,this.look)
      const {x,y,z}=this.look
      const yaw=clamp(Math.atan2(x,Math.max(.001,z)),-.33,.33)
      const pitch=clamp(Math.atan2(-y,Math.hypot(x,z)),-.211,.247)
      eye.yaw+=response*(yaw-eye.yaw)
      eye.pitch+=response*(pitch-eye.pitch)
      const blink=Math.max(this.model.optics.left,this.model.optics.right)
      Quaternion.RotationAxisToRef(eye.up,eye.yaw+shift,this.spin)
      eye.rest.multiplyToRef(this.spin,this.target)
      Quaternion.RotationAxisToRef(eye.right,eye.pitch+.002*Math.cos(3*t)+.003*fixB+blink*.053,this.spin)
      this.target.multiplyInPlace(this.spin)
      const q=eye.bone.rotationQuaternion
      Quaternion.SlerpToRef(q,this.target,this.ease,q)
    }
  }
}
