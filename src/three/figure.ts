import { BufferAttribute, DynamicDrawUsage, type Box3, type InterleavedBufferAttribute, type SkinnedMesh, type Sphere } from 'three'
import { clamp } from '../movement'
import { deformShape, neutralShape, shapeEdit, shapeFields, type Shape, type ShapeBuffers } from '../shape'
import type { PoseRig } from './motion/rig'
import type { Look } from '../looks'
import { supportFit, supportTargets, supportWeights, type SupportMotion } from '../support'
import { bindKnees, kneeTargets, kneeWeights } from '../knee'
import { thighMotion, thighTargets } from '../thigh'
import { pleatMotion, pleatTargets } from '../pleats'
import { drapeMotion, drapeTargets } from '../drape'
import type { Correction, FitMesh } from './figure/response'

type Attribute = BufferAttribute | InterleavedBufferAttribute

// GLTFLoader normally gives this rig packed float positions, float weights
// and byte joints. Respect accessor strides and normalized weights as well.
function packed(a:Attribute) {
  if(a instanceof BufferAttribute&&!a.normalized)return a.array
  const values=new Float32Array(a.count*a.itemSize)
  for(let i=0,k=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)values[k++]=a.getComponent(i,j)
  return values
}
function xyz(a:Attribute) {
  const data=packed(a)
  return data instanceof Float32Array?data:new Float32Array(data)
}

interface Panel extends FitMesh {
  mesh:SkinnedMesh
  geometry:SkinnedMesh['geometry']
  p:Float32Array
  n:Float32Array
  position:Attribute
  normal:Attribute
  morphs:SkinnedMesh['geometry']['morphAttributes']
  relative:boolean
  influences:SkinnedMesh['morphTargetInfluences']
  dictionary:SkinnedMesh['morphTargetDictionary']
  buffers?:ShapeBuffers
  keys:string[]
}
function panelFor(mesh:SkinnedMesh):Panel {
  const geometry=mesh.geometry,{position,normal,skinIndex,skinWeight}=geometry.attributes
  const p=xyz(position),n=xyz(normal)
  // Read the final sculpt, not the possibly stale GLB accessor bounds.
  let minY=Infinity,maxY=-Infinity,maxZ=-Infinity
  for(let i=1;i<p.length;i+=3){
    minY=Math.min(minY,p[i])
    maxY=Math.max(maxY,p[i])
    maxZ=Math.max(maxZ,p[i+1])
  }
  const name=String(mesh.userData.name??mesh.parent?.userData.name??mesh.name).replaceAll('_·_',' · ')
  return {
    mesh,geometry,p,n,position,normal,name,minY,maxY,maxZ,
    joints:packed(skinIndex),weights:packed(skinWeight),
    morphs:geometry.morphAttributes,relative:geometry.morphTargetsRelative,
    influences:mesh.morphTargetInfluences,dictionary:mesh.morphTargetDictionary,
    keys:[],
  }
}
interface Outfit {
  look:Look
  panels:Panel[]
  fitted?:Shape
  drivers:{values:number[];keys:string[]}[]
}

// GLTFLoader caches the exported rest bounds. SkinnedMesh recomputes its
// posed bounds lazily from getVertexPosition when they are null.
function invalidate(object:{boundingBox:Box3|null;boundingSphere:Sphere|null}){
  object.boundingBox=object.boundingSphere=null
}

function attributeFor(name:string,a:Float32Array) {
  const attribute=new BufferAttribute(a,3)
  attribute.name=name
  return attribute
}
function restoreMorphs(panel:Panel) {
  const {mesh,geometry}=panel
  geometry.morphAttributes=panel.morphs
  geometry.morphTargetsRelative=panel.relative
  if(mesh.geometry===geometry){
    mesh.morphTargetInfluences=panel.influences
    mesh.morphTargetDictionary=panel.dictionary
  }
  panel.keys=[]
}
function install(panel:Panel,targets:Correction[]) {
  const {mesh,geometry}=panel
  if(!targets.length){
    if(panel.keys.length)restoreMorphs(panel)
    return
  }
  geometry.morphAttributes={
    position:targets.map(t=>attributeFor(t.name,t.p)),
    normal:targets.map(t=>attributeFor(t.name,t.n)),
  }
  geometry.morphTargetsRelative=true
  mesh.updateMorphTargets()
  panel.keys=targets.map(t=>t.name)
}
function restore(group:Outfit) {
  for(const panel of group.panels){
    const {geometry,mesh}=panel
    if(!panel.keys.length&&!panel.buffers)continue
    geometry.dispose()
    geometry.setAttribute('position',panel.position)
    geometry.setAttribute('normal',panel.normal)
    restoreMorphs(panel)
    invalidate(geometry)
    invalidate(mesh)
  }
}

class Figure {
  private readonly groups=new Map<Look,Outfit>()
  private readonly current=neutralShape()
  private readonly weights=new Map<string,number>()
  private readonly knees
  private readonly thigh
  private readonly pleats
  private readonly thighSides:Int8Array
  private readonly drape
  private readonly breath
  private strength=1
  private active?:Outfit
  private dirty=false

  get bustStrength(){return this.strength}
  set bustStrength(value:number){if(Number.isFinite(value))this.strength=clamp(value)}

  constructor(actor:PoseRig){
    this.breath=actor.morphs.get('Inhale')![0]
    this.knees=bindKnees(actor)
    this.thigh=thighMotion(actor)
    this.pleats=pleatMotion(actor)
    this.drape=drapeMotion(actor)
    this.thighSides=new Int8Array(actor.bones.length)
    this.thighSides[actor.nodes.get('thigh_l')!.index]=1
    this.thighSides[actor.nodes.get('thigh_r')!.index]=-1
  }

  bind(look:Look,meshes:SkinnedMesh[]){
    let group=this.groups.get(look)
    if(group&&(group.panels.length!==meshes.length||
        group.panels.some((p,i)=>p.mesh!==meshes[i]||p.geometry!==meshes[i].geometry))){
      restore(group)
      group=undefined
    }
    if(!group){
      group={look,panels:meshes.map(panelFor),drivers:[]}
      this.groups.set(look,group)
    }
    if(this.active===group)return
    this.active=group
    this.weights.clear()
    this.fit(group)
  }

  // Coalesce drag events and multi-slider resets before the next draw.
  shape(shape:Shape) {
    for(const key of shapeFields){
      if(!Number.isFinite(shape[key]))continue
      const value=clamp(shape[key],-1,1)
      if(this.current[key]===value)continue
      this.current[key]=value
      this.dirty=true
    }
  }

  private fit(group:Outfit) {
    this.dirty=false
    const edit=shapeEdit(group.fitted,this.current)
    if(!edit)return
    this.weights.clear()
    group.drivers.length=0
    for(const panel of group.panels){
      const {mesh,geometry,p,n}=panel
      let changed=true
      const first=!edit.neutral&&!panel.buffers
      if(first){
        // Keep the authored attributes immutable. Allocate the editable
        // pair only on the first non-neutral fit of this particular outfit.
        const posed=new Float32Array(p.length),adjusted=new Float32Array(n.length)
        panel.buffers={reference:p,normal:n,posed,adjusted}
        geometry.dispose()
        geometry.setAttribute('position',new BufferAttribute(posed,3).setUsage(DynamicDrawUsage))
        geometry.setAttribute('normal',new BufferAttribute(adjusted,3).setUsage(DynamicDrawUsage))
      }
      const b=panel.buffers
      if(b){
        if(edit.neutral){b.posed.set(p);b.adjusted.set(n)}
        else changed=deformShape(b,this.current,edit.field)
        if(changed){
          geometry.attributes.position.needsUpdate=true
          geometry.attributes.normal.needsUpdate=true
        }
      }
      if(changed){
        const position=b?.posed??p,normal=b?.adjusted??n
        const targets=kneeTargets(panel,position,normal,this.knees)
        if(supportFit[group.look].hip)thighTargets(panel,position,normal,targets,this.current.hips)
        if(group.look==='Daily')pleatTargets(panel,position,normal,targets,this.thighSides)
        supportTargets(panel,position,normal,targets)
        drapeTargets(panel,position,normal,targets)
        // Three caches a packed morph texture per geometry and layer count.
        // Discard that cache even when a refit keeps the same target names.
        if(!first&&panel.keys.length)geometry.dispose()
        install(panel,targets)
        invalidate(geometry)
        invalidate(mesh)
      }
      if(panel.keys.length)group.drivers.push({values:mesh.morphTargetInfluences!,keys:panel.keys})
    }
    if(group.fitted)Object.assign(group.fitted,this.current)
    else group.fitted={...this.current}
  }

  update(reference:boolean,lag:SupportMotion['offset'],elastic:boolean,playDelta?:number) {
    const group=this.active
    if(!group)return
    if(this.dirty)this.fit(group)
    if(!reference){
      const gain=elastic?this.strength:0
      const profile=supportFit[group.look],inhale=this.breath.influence
      supportWeights(this.weights,lag,profile,gain,inhale)
      this.drape(this.weights,lag,gain,inhale)
      kneeWeights(this.weights,this.knees)
      if(profile.hip)this.thigh(this.weights)
      if(group.look==='Daily')this.pleats(this.weights,playDelta)
    }
    for(const {values,keys} of group.drivers){
      for(let i=0;i<keys.length;i++)values[i]=reference?0:this.weights.get(keys[i])!
    }
  }

  dispose() {
    for(const group of this.groups.values())restore(group)
    this.groups.clear()
    this.active=undefined
    this.weights.clear()
  }
}

export function createFigure(actor:PoseRig){return new Figure(actor)}
