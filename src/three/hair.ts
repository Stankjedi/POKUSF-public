import {
  BufferAttribute, Color, DataTexture, DirectionalLight, DoubleSide, FloatType,
  InstancedBufferGeometry, Matrix4, Mesh, MeshStandardMaterial, RGBAFormat,
  ShaderMaterial, Vector3, Vector4
} from 'three'
import type { BufferGeometry, Scene, SkinnedMesh, Texture } from 'three'
import type { HairStyle } from '../fibers/styles'
import type { ThreeMotion } from './motion'
import { makeGroom, metadataWidth, stations } from '../fibers/guides'
import vertex from '../fibers/fiber.vert.glsl?raw'
import fragment from '../fibers/fiber.frag.glsl?raw'
import sheen from '../optics/sheen.glsl?raw'
import lining from './hair/lining.glsl?raw'
import edge from './hair/edge.glsl?raw'
import { templeGuides, tuckPart } from './hair/temples'
import { combPart } from './hair/crown'

const attributes:Record<string,string>={position:'position',uv:'uv',matricesIndices:'skinIndex',matricesWeights:'skinWeight'}
function texture(data:Float32Array,width:number,height:number){
  const map=new DataTexture(data,width,height,RGBAFormat,FloatType)
  map.needsUpdate=true
  return map
}

function groom(cards:SkinnedMesh[],root:SkinnedMesh,style:HairStyle){
  const tied=style!=='long'&&style!=='silk'&&style!=='straight'
  // The shared guide builder only reads these four tightly packed GLB
  // attributes. There is no second loader, skeletal rig or scene.
  const sources:{material:{name:string},getVerticesData:(k:string)=>ArrayLike<number>}[]=cards.map(({geometry,material})=>({
    material:material as MeshStandardMaterial,getVerticesData:(k:string)=>{
      const data=geometry.getAttribute(attributes[k])?.array
      return k==='position'&&!tied?combPart(data,geometry.getAttribute('uv').array,style==='straight'):data
    }
  }))
  if(style==='sleek')sources.push(templeGuides(root))
  const data=makeGroom(sources,tied,style==='lowtail')
  if(!data)throw Error('모발 가이드를 읽을 수 없습니다.')
  // Tapering temporarily swaps the lining. Keep the original GLB positions
  // for disposal so rebinding a cached scene never applies the lift twice.
  if(data.lining&&!tied)data.lining.original.set(root.geometry.getAttribute('position').array)
  return {guides:texture(data.frames,4*stations,data.count),seeds:texture(data.metadata,metadataWidth,data.rows),
    count:data.totalFibers,section:data.section,lining:style==='sleek'?tuckPart(root):data.lining}
}

function strip(){
  const g=new InstancedBufferGeometry()
  const pos=new Float32Array(stations*6), index=new Uint16Array((stations-1)*6)
  for(let i=0;i<stations;i++){
    const t=i/(stations-1),j=2*i
    pos.set([-1,t,i,1,t,i],i*6)
    if(i)index.set([j-2,j-1,j,j-1,j+1,j],(i-1)*6)
  }
  g.setAttribute('position',new BufferAttribute(pos,3))
  g.setIndex(new BufferAttribute(index,1))
  return g
}

// Three supplies position, viewMatrix and projectionMatrix. Its bone texture
// stores world-space transforms, including the parent of the character.
const vertexShader=vertex.replace('attribute vec3 position;','')
  .replace('uniform mat4 view;','#define view viewMatrix')
  .replace('uniform mat4 projection;','#define projection projectionMatrix\nuniform mat4 hairBind;\nuniform float swept;')
  .replace('mat4 mv=view*world*skin;', edge+'\nmat4 mv=view*world*skin*hairBind;')
  // The new high knot passes over the middle part, well above the scalp.
  .replace('float translucent=glimpse*','float translucent=glimpse*(1.-swept*smoothstep(1.748,1.76,origin.y))*')
  .replace('strandColor=vec4(c,coverage);',`
    float parting=looseStyle*(1.-smoothstep(.007,.035,abs(p.x)))*smoothstep(1.687,1.719,p.y)*smoothstep(.074,.108,p.z);
    c+=parting*mix(ink*1.41,pale*.13,silver)*(.34+1.19*lift)*(.88+.25*weave);
    strandColor=vec4(c*mix(1.92,1.06,silver)+.003,coverage);`)
  .replace('// SHADING',sheen)
const fragmentShader=fragment.replace('uniform float linearTarget;', 'const float linearTarget=1.;')
  .replace(/}\s*$/,'#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}')

export function createHair(){
  const lighting={
    keyDirection:{value:new Vector3(.5,-.65,-1)},rimDirection:{value:new Vector3(-.5,-.42,.9)},
    fillDirection:{value:new Vector3(-.7,-.25,-.55)},keyColor:{value:new Color(1,.94,.89)},
    rimColor:{value:new Color(.63,.78,1)},fillColor:{value:new Color(.4,.44,.48)},
    silver:{value:0}
  }
  const uniforms={...lighting,guides:{value:null as Texture|null},seeds:{value:null as Texture|null},
    palette:{value:null as Texture|null},world:{value:new Matrix4()},hairBind:{value:new Matrix4()},
    display:{value:new Vector4(1080,.000073,1,1)},swept:{value:0},
    thinning:{value:new Vector4()},lockFlow:{value:new Vector4(0,0,0,0)},freeEnds:{value:new Vector3()}}
  const material=new ShaderMaterial({name:'SerinFibers',uniforms,vertexShader,fragmentShader,
    transparent:true,depthWrite:false,side:DoubleSide})
  material.forceSinglePass=true
  const fibers=new Mesh(strip(),material)
  fibers.frustumCulled=false
  fibers.name='Serin · individual strands'
  fibers.renderOrder=50
  fibers.raycast=()=>{}
  const viewport=new Vector4()
  const cache=new Map<BufferGeometry,ReturnType<typeof groom>>()
  const materials=new Map<string,MeshStandardMaterial>()
  const originals=new Map<SkinnedMesh,Pick<SkinnedMesh,'material'|'visible'|'renderOrder'|'castShadow'>>()
  const lights:DirectionalLight[]=[]
  let sceneRef:Scene|undefined
  let active:SkinnedMesh[]=[]
  let base:SkinnedMesh|undefined
  let visible=true
  let motion:ThreeMotion|undefined
  function link(owner:ThreeMotion){motion=owner}
  function relight(scene:Scene){
    if(scene!==sceneRef){
      sceneRef=scene
      lights.length=0
      scene.traverse(o=>{if(o instanceof DirectionalLight)lights.push(o)})
    }
    for(let i=0;i<3;i++){
      const light=lights[i]
      if(!light)continue
      const dir=i===0?lighting.keyDirection:i===1?lighting.fillDirection:lighting.rimDirection
      const color=i===0?lighting.keyColor:i===1?lighting.fillColor:lighting.rimColor
      const p=light.matrixWorld.elements,t=light.target.matrixWorld.elements
      dir.value.set(t[12]-p[12],t[13]-p[13],t[14]-p[14])
      color.value.copy(light.color).multiplyScalar(light.intensity*(i===0?.5:i===1?.53:1))
    }
  }
  fibers.onBeforeRender=renderer=>{
    if(!base)return
    uniforms.display.value.x=renderer.getCurrentViewport(viewport).w
    uniforms.world.value.multiplyMatrices(base.matrixWorld,base.bindMatrixInverse)
    uniforms.hairBind.value.copy(base.bindMatrix)
    uniforms.palette.value=base.skeleton.boneTexture
  }
  function shell(source:MeshStandardMaterial){
    const name=source.name
    const prev=materials.get(name)
    if(prev)return prev
    const mat=new MeshStandardMaterial({name,map:source.map,side:DoubleSide,roughness:.49,
      transparent:!name.endsWith('base'),depthWrite:name.endsWith('base'),
      opacity:name.endsWith('base')?1:name.endsWith('veil')?.32:.44})
    mat.forceSinglePass=true
    if(name.endsWith('base'))mat.onBeforeRender=(_renderer,scene)=>relight(scene)
    mat.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,lighting)
      shader.vertexShader='varying vec3 hairRest;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nhairRest=position;')
      shader.fragmentShader='varying vec3 hairRest;\nuniform vec3 keyDirection,fillDirection,rimDirection,keyColor,fillColor,rimColor;\nuniform float silver;\n'+
        sheen+shader.fragmentShader.replace('#include <opaque_fragment>',lining+'\n#include <opaque_fragment>')
    }
    materials.set(name,mat)
    return mat
  }
  function show(){
    for(const card of active)card.visible=visible&&!(card.material as MeshStandardMaterial).name.endsWith('strand')
    fibers.visible=visible
  }
  function bind(cards:SkinnedMesh[],style:HairStyle){
    const root=cards.find(m=>(m.material as MeshStandardMaterial).name.endsWith('base'))
    const parent=cards[0]?.parent
    if(!root?.skeleton||!parent)throw Error('모발 관절을 찾을 수 없습니다.')
    let data=cache.get(root.geometry)
    if(!data){
      data=groom(cards,root,style)
      cache.set(root.geometry,data)
      if(data.lining){
        const attr=root.geometry.getAttribute('position')
        attr.array.set(data.lining.tapered)
        attr.needsUpdate=true
      }
    }
    if(!root.skeleton.boneTexture)root.skeleton.computeBoneTexture()
    for(const old of active)old.visible=false
    for(const card of cards){
      if(!originals.has(card))originals.set(card,{
        material:card.material,visible:card.visible,renderOrder:card.renderOrder,castShadow:card.castShadow
      })
      const source=card.material as MeshStandardMaterial
      if(!source.name.endsWith('strand'))card.material=shell(source)
      // Only the dense support should occlude the key. A shadow pass for
      // the translucent sheets would stamp their edges on the forehead.
      card.castShadow=card===root
      card.renderOrder=49
    }
    base=root
    active=cards
    uniforms.guides.value=data.guides
    uniforms.seeds.value=data.seeds
    uniforms.swept.value=style==='sleek'?1:0
    uniforms.thinning.value.set(.00001,data.section,data.section,data.count)
    fibers.geometry.instanceCount=data.count
    fibers.layers.mask=root.layers.mask
    if(fibers.parent!==parent)parent.add(fibers)
    show()
  }
  function update(dt:number,silver:boolean,on:boolean,wind:number){
    if(visible!==on){visible=on;show()}
    lighting.silver.value=Number(silver)
    if(!on)return
    const flow=uniforms.lockFlow.value,ends=uniforms.freeEnds.value
    if(!motion){
      flow.z=wind
      flow.w+=dt
    }else if(motion.reference.active||!motion.physics.enabled){
      flow.set(0,0,0,0)
      ends.set(0,0,0)
    }else{
      const {locks,freeEnds}=motion.physics
      flow.set(locks.x,locks.y,locks.z,locks.w)
      ends.set(freeEnds.x,freeEnds.y,freeEnds.z)
    }
  }
  function dispose(){
    fibers.removeFromParent()
    fibers.geometry.dispose()
    material.dispose()
    for(const mat of materials.values())mat.dispose()
    for(const [card,initial] of originals)Object.assign(card,initial)
    for(const [geometry,data] of cache){
      data.guides.dispose()
      data.seeds.dispose()
      if(data.lining){
        const attr=geometry.getAttribute('position')
        attr.array.set(data.lining.original)
        attr.needsUpdate=true
      }
    }
    materials.clear()
    cache.clear()
    originals.clear()
    active=[]
    base=undefined
    uniforms.guides.value=uniforms.seeds.value=uniforms.palette.value=null
    lights.length=0
    sceneRef=undefined
    motion=undefined
  }
  return {bind,link,update,dispose}
}
