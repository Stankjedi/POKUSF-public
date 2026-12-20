import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { PoseRig } from './three/motion/rig'
import type { Look } from './looks'

export type StudyExpression='neutral'|'closed'|'smile'

/** A reversible measurement stance derived from this rig's bind axes.
 * Use existing joint lengths and ankle orientation. The pose buffer is
 * separate from the live mixer, foot locks and secondary motion. */
export class ReferencePose {
  active=false
  expression:StudyExpression='neutral'
  private joints
  private channels
  private hips
  private stance:Vector3[]=[]
  private previous=new Vector3()

  constructor(private actor:PoseRig, private outfit:{readonly look:Look}){
    const get=(name:string)=>actor.nodes.get(name)!
    this.hips=get('pelvis')
    this.joints=actor.bones
      .map(n=>({rotation:n.rotationQuaternion,saved:n.rotationQuaternion.clone(),reference:[] as Quaternion[]}))
    this.channels=[...actor.morphs].map(([name,targets])=>({name,targets,prior:0}))
    const point=(name:string)=>get(name).computeWorldMatrix().getTranslation()
    const aim=(name:string,rotation:Quaternion)=>{
      const n=get(name)
      const parent=n.parent!
      parent.computeWorldMatrix()
      parent.absoluteRotationQuaternion.conjugate().multiplyToRef(rotation,n.rotationQuaternion).normalize()
    }
    const align=(name:string,next:string,x:number,z:number)=>{
      const axis=point(next).subtract(point(name)).normalize()
      const d=Quaternion.FromUnitVectorsToRef(axis,new Vector3(x,-1,z).normalize(),new Quaternion())
      aim(name,d.multiply(get(name).absoluteRotationQuaternion))
    }
    const height=point('foot_l').y
    const inv=Matrix.Invert(this.hips.parent!.computeWorldMatrix())
    // The two boot-cut cuffs need 6 cm more separation than the fitting
    // suit. Preserve the knee centres, leg lengths and planted soles.
    for(const shinSlope of [.006,.066]){
      for(const s of ['l','r']){
        const sign=s==='l'?1:-1
        const foot='foot_'+s
        const sole=get(foot).computeWorldMatrix().getRotationMatrix()
        align('thigh_'+s,'calf_'+s,-sign*.062,.062)
        align('calf_'+s,foot,sign*shinSlope,-.058)
        aim(foot,Quaternion.FromRotationMatrix(sole))
        align('upperarm_'+s,'lowerarm_'+s,sign*.204,-.043)
        align('lowerarm_'+s,'hand_'+s,sign*.289,.061)
        align('hand_'+s,'middle_03_'+s,sign*.034,.106)
      }
      this.stance.push(this.hips.position.add(Vector3.TransformNormal(new Vector3(0,height-point('foot_l').y,0),inv)))
      for(const j of this.joints){
        j.reference.push(j.rotation.clone())
        j.rotation.copyFrom(j.saved)
      }
    }
    actor.optics.update()
  }
  fit(){
    if(!this.active)return
    const slot=Number(this.outfit.look==='Street')
    this.hips.position.copyFrom(this.stance[slot])
    for(const j of this.joints)j.rotation.copyFrom(j.reference[slot])
    this.actor.optics.update()
  }
  compare(expression:StudyExpression) {
    this.set(true)
    this.expression=expression
    for(const {name} of this.channels){
      const value=expression==='closed'&&name.startsWith('Blink.')?1:
        expression==='smile'&&name==='Smile'?.77:0
      this.actor.setShape(name,value)
    }
  }
  set(on:boolean){
    if(on===this.active)return
    this.active=on
    this.expression='neutral'
    if(on){
      this.previous.copyFrom(this.hips.position)
      for(const j of this.joints)j.saved.copyFrom(j.rotation)
      this.fit()
    } else {
      this.hips.position.copyFrom(this.previous)
      for(const j of this.joints)j.rotation.copyFrom(j.saved)
      this.actor.optics.update()
    }
    for(const c of this.channels){
      if(on)c.prior=c.targets[0].influence
      this.actor.setShape(c.name,on?0:c.prior)
    }
  }
}
