import { Group, MeshStandardMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three'
import type { Material, Object3D, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Obstacle } from '../controller'
import type { HairStyle } from '../fibers/styles'
import { looks, type Look } from '../looks'
import { neutralShape, type Region } from '../shape'
import { fitPortrait } from './sculpt'
import { fitTorso } from './torso'
import { createSkin } from './skin'
import { createEyes } from './eyes'
import { trim } from './fringe'
import { createFabric } from './fabric'
import { createFigure } from './figure'
import { createHair } from './hair'
import { highBun } from './hair/bun'
import { fitLocks } from './locks'
import { ThreeMotion } from './motion'

export type Hairstyle=HairStyle|'high'
export const hairstyles:Record<Hairstyle,string>={
  high:'하이 번',
  long:'긴 머리',silk:'웨이브',straight:'긴 생머리',lowtail:'로우 포니',
  bobcut:'단발',updo:'앞머리 번',sleek:'올림머리',
}
export const outfits:Record<Look,string>={
  Street:'스트리트',Daily:'데일리',Nocturne:'녹턴',Tide:'타이드',
  Fit:'피팅복',Mist:'미스트',Office:'오피스',Cotton:'코튼',
}
export function parts(root:Object3D){
  const items:SkinnedMesh[]=[]
  root.traverse(obj=>{if((obj as SkinnedMesh).isSkinnedMesh)items.push(obj as SkinnedMesh)})
  return items
}
function checkRig(source:Skeleton,target:Skeleton){
  if(source===target)return
  if(source.bones.length!==target.bones.length||source.bones.some((b,i)=>
    b.name!==target.bones[i].name||source.boneInverses[i].elements.some((e,k)=>
    Math.abs(target.boneInverses[i].elements[k]-e)>.000005)))throw Error('세린과 착용 모델의 관절 또는 기본 자세가 다릅니다.')
}
function original(mesh:SkinnedMesh):string{
  return mesh.userData.name??mesh.parent?.userData.name??mesh.name.replaceAll('_·_',' · ')
}
function configure(mesh:SkinnedMesh){
  const mat=mesh.material as MeshStandardMaterial
  mesh.frustumCulled=false
  mesh.userData.name=original(mesh)
  for(const tex of [mat.map,mat.normalMap,mat.roughnessMap,mat.metalnessMap])
    if(tex)tex.anisotropy=8
}

export async function createActor(obstacles:Obstacle[],progress:(value:number)=>void){
  const loader=new GLTFLoader()
  const source=await loader.loadAsync('/models/Serin.glb')
  progress(.36)
  const root=source.scene,initial=parts(root)
  const skeleton=initial[0].skeleton
  const hair=createHair(),skin=createSkin(),eyes=createEyes(),fabric=createFabric()
  const sets=new Map<Look,SkinnedMesh[]>(),styles=new Map<Hairstyle,SkinnedMesh[]>()
  const pending=new Map<Hairstyle,Promise<SkinnedMesh[]>>()
  const originals=new Set<Material>()
  const body:SkinnedMesh[]=[],firstHair:SkinnedMesh[]=[]
  const figures=new Group()
  figures.name='Atelier'
  root.add(figures)
  function fit(mesh:SkinnedMesh){
    const g=mesh.geometry
    const p=g.getAttribute('position'),n=g.getAttribute('normal')
    const name=original(mesh)
    if(!/Manicure|Toenails/.test(name)){
      fitTorso(p.array as Float32Array,n.array as Float32Array,name)
      p.needsUpdate=n.needsUpdate=true
      g.computeBoundingBox()
    }
    const material=mesh.material as MeshStandardMaterial
    if(material.name.endsWith('Skin'))skin.apply(mesh)
    else fabric.apply(mesh)
  }
  for(const m of initial){
    configure(m)
    const material=m.material as MeshStandardMaterial
    originals.add(material)
    if(original(m).startsWith('Street · ')){
      fit(m);body.push(m)
    }else if(material.name.startsWith('Onyx'))firstHair.push(m)
    else if(material.name==='Cornea')eyes.apply(m)
    else if(/^(Complexion|Mucosa|Brows · |Lashes · )/.test(material.name)){
      fitPortrait(m)
      if(/^(Brows|Lashes)/.test(material.name))trim(m)
      else skin.apply(m)
    }
  }
  sets.set('Street',body)
  styles.set('long',firstHair)
  let loaded=1
  const bind=(other:Group)=>{
    const items=parts(other)
    for(const rig of new Set(items.map(m=>m.skeleton)))checkRig(rig,skeleton)
    for(const mesh of items){
      configure(mesh)
      originals.add(mesh.material as Material)
      mesh.bind(skeleton,mesh.bindMatrix)
      figures.add(mesh)
      mesh.visible=false
    }
    return items
  }
  await Promise.all(looks.slice(1).map(async name=>{
    const outfit=await loader.loadAsync('/models/'+name+'.glb')
    const items=bind(outfit.scene)
    if(!items.length||items.some(m=>!original(m).startsWith(name+' · ')))throw Error('의상 데이터가 올바르지 않습니다. '+name)
    for(const mesh of items)fit(mesh)
    sets.set(name,items)
    progress(.36+ .40*(loaded++/7))
  }))
  root.updateMatrixWorld(true)
  const motion=new ThreeMotion(root,source.animations,skeleton,obstacles)
  hair.link(motion)
  const locks=fitLocks(motion),figure=createFigure(motion.actor)
  const shape=neutralShape()
  const eyeL=skeleton.getBoneByName('gaze_l')!,eyeR=skeleton.getBoneByName('gaze_r')!
  const centers=[new Vector3(),new Vector3()]
  const eye=new Vector3()
  const state={look:'Street' as Look,style:'long' as Hairstyle,silver:false,hair:true,summer:false,elastic:true}
  let request=0,disposed=false
  hair.bind(firstHair,'long')
  figure.bind('Street',body)
  function look(next:Look){
    if(state.look===next)return
    const nextSet=sets.get(next)!
    figure.bind(next,nextSet)
    for(const mesh of sets.get(state.look)!)mesh.visible=false
    for(const mesh of nextSet)mesh.visible=true
    motion.look=state.look=next
    motion.reference.fit()
  }
  function fetchStyle(next:Hairstyle):Promise<SkinnedMesh[]>{
    const known=styles.get(next)
    if(known)return Promise.resolve(known)
    const inFlight=pending.get(next)
    if(inFlight)return inFlight
    const load=next==='high'?fetchStyle('sleek').then(source=>{
      const cards=highBun(source)
      for(const m of cards){
        originals.add(m.material as Material)
        figures.add(m)
        m.visible=false
        m.frustumCulled=false
      }
      return cards
    }):loader.loadAsync('/models/'+next[0].toUpperCase()+next.slice(1)+'.glb').then(other=>bind(other.scene))
    const job=load.then(created=>{
      if(created.length!==firstHair.length)throw Error('헤어 레이어를 확인해 주세요.')
      styles.set(next,created)
      return created
    }).finally(()=>pending.delete(next))
    pending.set(next,job)
    return job
  }
  async function hairstyle(next:Hairstyle){
    const token=++request
    if(state.style===next)return
    const cards=await fetchStyle(next)
    if(token!==request||disposed)return
    hair.bind(cards,next==='high'?'sleek':next)
    motion.loose=next==='long'||next==='silk'
    state.style=next
  }
  function measure(dt:number,yaw:number){
    motion.update(dt,yaw)
    eyeL.getWorldPosition(centers[0])
    eyeR.getWorldPosition(centers[1])
    eye.lerpVectors(centers[0],centers[1],.5)
  }
  function finish(camera:Vector3,dt:number,follow:boolean){
    motion.aim(camera,eye,dt,follow)
    const pose=motion.actor.optics
    skin.update(pose.left,pose.right,pose.smile)
    eyes.update(pose.left,pose.right,pose.smile)
    const ref=motion.reference.active
    figure.update(ref,motion.physics.compliance,state.elastic,motion.controller.preview||ref?undefined:dt)
    if(state.hair)locks(state.look,state.style==='high'?'sleek':state.style,shape)
    hair.update(dt,state.silver,state.hair,motion.physics.wind)
    // Three's view and shadow passes read this single palette.
    root.updateMatrixWorld()
    skeleton.update()
  }
  function adjust(key:Region,value:number){
    shape[key]=Math.max(-1,Math.min(1,value))
    motion.hips=shape.hips
    motion.legs=shape.legs
    figure.shape(shape)
  }
  function dispose(){
    disposed=true
    hair.dispose();skin.dispose();eyes.dispose();figure.dispose();fabric.dispose()
    const textures=new Set<Texture>()
    for(const mat of originals){
      for(const value of Object.values(mat))if(value?.isTexture)textures.add(value)
      mat.dispose()
    }
    textures.forEach(t=>t.dispose())
    parts(root).forEach(m=>m.geometry.dispose())
    skeleton.dispose()
    root.removeFromParent()
  }
  return {root,skeleton,eye,state,sets,styles,shape,figure,look,hairstyle,motion,measure,finish,adjust,
    summer(on:boolean){state.summer=on;fabric.summer(on)},dispose}
}
export type Actor=Awaited<ReturnType<typeof createActor>>
