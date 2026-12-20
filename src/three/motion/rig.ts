import type { Group, Object3D, Skeleton, SkinnedMesh } from 'three'
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import type { Look } from '../../looks'

// A working pose for the shared IK and secondary solvers. This is only
// numeric storage. GLTFLoader owns the visible skeleton. The bind and
// live coordinates are right-handed, Y-up, +Z-forward, in metres.
export class PoseNode {
  readonly name:string
  readonly position:Vector3
  readonly rotationQuaternion:Quaternion
  readonly scaling:Vector3
  readonly absolutePosition=Vector3.Zero()
  readonly absoluteRotationQuaternion=Quaternion.Identity()
  readonly world=Matrix.Identity()
  private readonly local=Matrix.Identity()
  readonly bind:Matrix
  readonly inverseBind:Matrix
  constructor(readonly source:Object3D,readonly parent:PoseNode|null,rig:Skeleton,readonly index=-1){
    this.name=source.name
    const p=source.position,q=source.quaternion,s=source.scale
    this.position=new Vector3(p.x,p.y,p.z)
    this.rotationQuaternion=new Quaternion(q.x,q.y,q.z,q.w)
    this.scaling=new Vector3(s.x,s.y,s.z)
    this.computeWorldMatrix()
    this.bind=this.local.clone()
    this.inverseBind=index<0?Matrix.Invert(this.world):Matrix.FromArray(rig.boneInverses[index].elements)
  }
  getAbsolutePosition(){
    this.computeWorldMatrix()
    return this.absolutePosition
  }
  computeWorldMatrix(){
    Matrix.ComposeToRef(this.scaling,this.rotationQuaternion,this.position,this.local)
    if(this.parent)this.local.multiplyToRef(this.parent.computeWorldMatrix(),this.world)
    else this.world.copyFrom(this.local)
    this.world.decompose(undefined,this.absoluteRotationQuaternion,this.absolutePosition)
    return this.world
  }
  write(){
    const node=this.source,p=this.position,q=this.rotationQuaternion,s=this.scaling
    node.position.set(p.x,p.y,p.z)
    node.quaternion.set(q.x,q.y,q.z,q.w)
    node.scale.set(s.x,s.y,s.z)
    if(!node.matrixAutoUpdate)node.updateMatrix()
  }
}

class HeadFrame {
  readonly worldToSculpt=Matrix.Identity()
  readonly bindHead:Matrix
  left=0
  right=0
  smile=0
  constructor(readonly head:PoseNode){
    this.bindHead=head.computeWorldMatrix().clone()
  }
  update(){
    this.head.computeWorldMatrix().invertToRef(this.worldToSculpt)
    this.worldToSculpt.multiplyToRef(this.bindHead,this.worldToSculpt)
  }
}

class FaceChannel {
  constructor(readonly name:string,private values:number[],private index:number){}
  get influence(){return this.values[this.index]}
  set influence(value:number){this.values[this.index]=value}
}

function meshName(mesh:SkinnedMesh){
  // GLTFLoader replaces spaces and splits multi-material meshes into
  // named children. Its node extras still carry the authored name.
  const name=mesh.userData.name??mesh.parent?.userData.name??mesh.name
  return String(name).replaceAll('_·_',' · ')
}

function isSkinned(mesh:Object3D):mesh is SkinnedMesh {
  return 'isSkinnedMesh' in mesh && mesh.isSkinnedMesh===true
}

export class PoseRig {
  readonly channels=new Map<string,Record<string,number>>()
  readonly morphs=new Map<string,FaceChannel[]>()
  readonly root:PoseNode
  readonly nodes=new Map<string,PoseNode>()
  readonly bones:PoseNode[]
  readonly optics:HeadFrame
  private readonly eyes:PoseNode[]
  private readonly footwear:{name:string;mesh:SkinnedMesh}[]=[]
  constructor(readonly group:Group,readonly skeleton:Skeleton){
    const hierarchy=new Map<Object3D,PoseNode>()
    const indices=new Map<Object3D,number>(skeleton.bones.map((bone,i)=>[bone,i]))
    const get=(object:Object3D):PoseNode=>{
      const known=hierarchy.get(object)
      if(known)return known
      if(object!==group&&!object.parent)throw Error('캐릭터 루트 아래에 본이 없습니다. '+object.name)
      const n=new PoseNode(object,object===group?null:get(object.parent!),skeleton,indices.get(object))
      hierarchy.set(object,n)
      return n
    }
    this.root=get(group)
    this.bones=skeleton.bones.map(bone=>{
      const n=get(bone)
      this.nodes.set(n.name,n)
      return n
    })
    const head=this.nodes.get('head')
    if(!head)throw Error('머리 관절을 찾을 수 없습니다.')
    this.optics=new HeadFrame(head)
    this.eyes=['gaze_l','gaze_r'].map(name=>this.nodes.get(name)!)
    group.traverse(mesh=>{
      if(!isSkinned(mesh)||mesh.skeleton!==skeleton)return
      const g=mesh.geometry
      if(!g.boundingBox)g.computeBoundingBox()
      if(g.boundingBox!.min.y<=.0001)this.footwear.push({name:meshName(mesh),mesh})
      const names=mesh.morphTargetDictionary,values=mesh.morphTargetInfluences
      if(!names||!values)return
      this.channels.set(mesh.name,names)
      for(const [key,index] of Object.entries(names)){
        const entries=this.morphs.get(key)??[]
        entries.push(new FaceChannel(key,values,index))
        this.morphs.set(key,entries)
      }
    })
  }
  // The arch spans two joints. Cache each sole point's bind coordinates
  // and toe weight at load time. BufferAttribute access also respects
  // packed integer weights and interleaved GLB vertex streams.
  tread(look:Look,side:number,ball:number) {
    const points:number[]=[]
    for(const {name,mesh} of this.footwear){
      if(!name.startsWith(look+' · '))continue
      const {position,skinIndex,skinWeight}=mesh.geometry.attributes
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i)
        if(y>.047||x*side<0)continue
        let weight=0
        for(let j=0;j<4;j++)if(skinIndex.getComponent(i,j)===ball)weight+=skinWeight.getComponent(i,j)
        points.push(x,y,position.getZ(i),weight)
      }
    }
    return new Float32Array(points)
  }
  setShape(name:string,value:number){
    if(name==='Blink.L')this.optics.left=value
    if(name==='Blink.R')this.optics.right=value
    if(name==='Smile')this.optics.smile=value
    const list=this.morphs.get(name)
    if(list)for(const item of list)item.influence=value
  }
  sync(){
    this.root.write()
    for(const bone of this.bones)bone.write()
    this.group.updateMatrixWorld(true)
    this.skeleton.update()
  }
  // Camera tracking is a late pass. Leave the groom and wardrobe joints
  // touched by the Three.js rig alone when the gaze is refined.
  syncEyes(){
    let changed=false
    for(const eye of this.eyes){
      const {source,rotationQuaternion:q}=eye,r=source.quaternion
      if(q.x===r.x&&q.y===r.y&&q.z===r.z&&q.w===r.w)continue
      r.set(q.x,q.y,q.z,q.w)
      if(!source.matrixAutoUpdate)source.updateMatrix()
      source.updateWorldMatrix(false,true)
      changed=true
    }
    if(changed)this.skeleton.update()
  }
}
