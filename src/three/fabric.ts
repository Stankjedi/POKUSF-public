import { Color, MeshPhysicalMaterial, MeshStandardMaterial, RepeatWrapping, TextureLoader, Vector2, Vector4 } from 'three'
import type { SkinnedMesh, Texture } from 'three'
import chart from '../textile/chart.glsl?raw'
import projection from '../textile/projection.glsl?raw'
import thread from '../textile/thread.glsl?raw'
import finish from '../textile/finish.glsl?raw'
import direct from './fabric/direct.glsl?raw'
import wash from './fabric/wash.glsl?raw'
import fibres from './fabric/fibres.glsl?raw'
import nylon from './fabric/nylon.glsl?raw'

// Swatch side and yarn pitch in mm, followed by the extra falloff along
// a fibre and the share of light from the crossing set of yarns. Leather
// has no preferred axis. Strongly skewed trim uses the rest mesh.
const swatches={
  twill:[36,.92,18,.36],jersey:[26,1.05,11,.41],tricot:[24,.93,29,.22],
  merino:[36,1.98,8,.46],flannel:[40,1.05,6,.43],sateen:[25,.69,62,.12],
  nappa:[34,1.18,0,0],
}
type Yarn=keyof typeof swatches
// The last two coefficients leave headroom for highlights on undyed cloth
// and limit the mirror-like response of smooth, tightly wound synthetics.
type Fabric=[name:Yarn,uMm:number,vMm:number,slope:number,dye:number,rough:number,
  nap:number,sheen:number,diffuseScale?:number,specularScale?:number]
const denim:Fabric=['twill',240,264,.76,.78,.002,.49,.16]
const facing:Fabric=['twill',132,120,.61,.45,-.028,.55,.09]
const cotton:Fabric=['jersey',150,124,.63,.54,.012,.71,.10,.82]
const merino:Fabric=['merino',146,106,.91,.81,.051,1.07,.085,1,.76]
const wool:Fabric=['flannel',118,133,.67,.66,.052,.85,.11]
const tape:Fabric=['flannel',0,0,.46,.46,.008,.46,.2]
const hide:Fabric=['nappa',0,0,.88,.42,.017,.05,.15]
const gloss:Fabric=['nappa',0,0,.39,.26,.008,.02,.23]
const lining:Fabric=['sateen',0,0,.54,.28,-.018,.14,.69]
const satin:Fabric=['sateen',112,85,.47,.52,.014,.085,.96]
const jersey:Fabric=['jersey',35,34,.77,.50,.016,.78,.085,.82]
const elastic:Fabric=['tricot',24,32,.67,.46,.093,.14,.28,1,.52]
const rib:Fabric=['merino',23,21,.54,.37,.017,.6,.14]
const poplin:Fabric=['sateen',128,128,.54,.41,.014,.37,.29,.71,.67]
const business:Fabric=['flannel',128,128,.78,.66,.027,.82,.14]
const brushed:Fabric=['sateen',0,0,.115,.046,.012,0,.20]
const polished:Fabric=['sateen',0,0,.049,.021,.004,0,.10]
const sole:Fabric=['nappa',0,0,.28,.11,.026,.045,.039]

// Cylindrical charts split on a meridian. Match the number of original
// UV turns (_texture in mist.py and _sewn in office.py) with a whole
// number of swatches. Preserve each panel's original UVs and V scale.
function tubular([name,u,...rest]:Fabric,turns:number):Fabric {
  const span=swatches[name][0]
  return [name,Math.round(u*turns/span)*span/turns,...rest]
}

const fabrics:Record<string,Fabric>={
  'Aster · Worn twill':denim,'Aster · Washed facing':facing,'Aster · Oat milk rib':cotton,
  'Aster · Binding':tape,'Aster · Pebbled leather':hide,'Aster · Patent':gloss,
  'Aster · Fold':tape,'Aster · Ecru cord':['sateen',3.1,4.4,.28,.23,.02,.25,.26],
  'Afterhours · Mulberry silk':['sateen',52,444,.56,.45,-.026,.16,.83],
  'Afterhours · Foldover binding':tape,'Afterhours · Petersham ribbon':tape,
  'Afterhours · Cotton jersey':['jersey',90,92,.58,.48,-.01,.59,.1],
  'Afterhours · Fine rib merino':merino,'Afterhours · Fine socks':merino,
  'Afterhours · Knife pleats':wool,'Afterhours · Black calfskin':hide,
  'Afterhours · Pearl napa':hide,'Afterhours · Cloud suede':['nappa',0,0,.74,.49,.022,.87,.08],
  'Afterhours · Compression lining':['tricot',0,0,.56,.41,.01,.29,.15],
  'Atria · Onyx couture':satin,'Atria · Satin lining':lining,
  'Atria · Eclipse chiffon':['sateen',372,925,.46,.37,.024,.16,.63],
  'Atria · Damson nappa':hide,
  'Tide · Deep sea':elastic,'Tide · Surf':elastic,'Tide · Binding':tape,
  'Tide · Pearl':hide,'Studio · Pearl knit':['tricot',672,1560,.63,.53,.006,.26,.40,.84],
  'Mist · Jersey':tubular(jersey,22),'Mist · Sleeve':tubular(jersey,7),
  'Mist · Leggings':tubular(['tricot',390,33,.72,.68,-.007,.38,.245],1),
  'Mist · Waist':tubular(['tricot',20,75,.56,.43,.014,.27,.15],37),
  'Mist · Collar':tubular(rib,21),'Mist · Cuff':tubular(rib,10),'Mist · Hem':tubular(rib,10),
  'Mist · Binding':tape,'Mist · Deep sea':hide,'Mist · Pearl':hide,'Mist · Surf':tape,
  // 22 and 26 turns of the cotton panels both close at 1.5 repeats,
  // while the two elastic bands use 6 and 7 turns at 5 repeats.
  'Cotton · Jersey':['jersey',39,34,.60,.42,.021,.72,.10],
  'Cotton · Binding':['jersey',39,34,.53,.37,.013,.58,.12],
  'Cotton · Elastic':['tricot',120,32,.47,.27,.016,.26,.24],
  'Office · Blouse':poplin,'Office · Sleeve':poplin,'Office · Collar':poplin,
  'Office · Cuff':poplin,'Office · Placket':poplin,'Office · Yoke':poplin,
  'Office · Skirt':business,'Office · Band':business,'Office · Facing':business,
  'Office · Lining':business,'Office · Leather':hide,'Office · Welt':hide,'Office · Patent':gloss,
  // Four UV turns per leg with thirteen tricot repeats at the back seam.
  'Office · Stocking':tubular(['tricot',76,80,.39,.29,.022,.045,.46],4),
  'Office · Thread':tape,'Office · Piping':business,
  'Aster · Brushed silver':brushed,'Aster · Titanium':brushed,
  'Afterhours · Brushed silver':brushed,'Afterhours · Rhodium':polished,
  'Atria · Fluted vermeil':brushed,'Atria · Auric brass':polished,'Atria · Moon gold':polished,
  'Atria · Obsidian glaze':gloss,'Tide · Gold':polished,'Office · Metal':brushed,
  'Aster · Bone white':hide,'Aster · Porcelain':gloss,'Afterhours · White foxing':sole,
  'Aster · Tread':sole,'Afterhours · Tread':sole,'Atria · Tread':sole,'Tide · Tread':sole,
  'Mist · Tread':sole,'Office · Tread':sole,'Studio · Tread':sole,
}

// Linear multipliers for the original swatches. The same UVs, ORM maps,
// embossed grain and the hand-painted denim abrasion remain on the garment.
type Dye=[red:number,green:number,blue:number,roughness?:number,relief?:number]
const dyes:Record<string,Dye>={
  // Compensate the dark #1a1a24 tape in linear space, including its weave.
  'Binding':[93,105,66],
  'Worn twill':[6.32,8.54,10.15,.982,.765],
  'Washed facing':[5.75,7.85,9.17,.965,.765],
  'Oat milk rib':[1.064,1.205,1.586,.947,.656],
  'Ecru cord':[1.035,1.35,1.966],
  'Fold':[8.26,10.08,9.37],
  'Pebbled leather':[1.22,1.16,1.12,.98],
  'Brushed silver':[1.40,1.36,1.30,.205],
  'Titanium':[1.75,1.84,1.86,.245],
  'Dewdrop':[5.4,1.36,1.49,.124],
}

// Facets, enamel and patent finishes need a separate dielectric topcoat.
// Keep all of GLTFLoader's colour, vertex, tangent and transparency data.
const coats:Record<string,[weight:number,rough:number,ior:number]>={
  'Aster · Dewdrop':[.80,.105,1.56],'Aster · Patent':[.57,.16,1.5],
  'Afterhours · Grenadine enamel':[.68,.15,1.49],
  'Atria · Beryl':[.73,.088,1.58],'Atria · Star facet':[.78,.095,1.56],
  'Atria · Obsidian glaze':[.54,.15,1.50],
  'Office · Pearl':[.42,.21,1.53],'Office · Patent':[.64,.13,1.5],
}

function coat(source:MeshStandardMaterial,[weight,roughness,ior]:typeof coats[string]) {
  const m=new MeshPhysicalMaterial()
  const defines=m.defines
  MeshStandardMaterial.prototype.copy.call(m,source)
  m.defines=defines
  m.clearcoat=weight
  m.clearcoatRoughness=roughness
  m.ior=ior
  return m
}

const uniforms=`
uniform sampler2D loomMap;
uniform vec4 loomScale;
uniform vec4 loomSurface;
uniform vec4 loomLight;
uniform vec2 loomBalance;
uniform float loomReady;
`
// The stock shader computes its lights in view space. All vectors in the
// shared textile routines use that same orthonormal basis, in metres.
const space=`
vec3 vPositionW=-vViewPosition;
vec3 geometricNormalW=nonPerturbedNormal;
vec3 viewDirectionW=isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
vec3 normalW=normal;
vec3 surfaceAlbedo=diffuseColor.rgb*loomBalance.x;
float loomDelta;
`
const energy=`
reflectedLight.indirectDiffuse*=1.-.13*loomSurface.w-.32*loomCavity;
reflectedLight.directSpecular*=loomBalance.y*(1.-.49*loomSurface.w-.37*loomLight.x-loomCavity);
reflectedLight.indirectSpecular*=loomBalance.y*(1.-.34*loomSurface.w-.21*loomLight.x-loomCavity);
reflectedLight.directSpecular+=loomReturn*(sqrt(max(vec3(.0001),surfaceAlbedo))+.063)*(1.-loomCavity);
`

type Swatch={map:Texture,ready:{value:number}}

function textile(m:MeshStandardMaterial,spec:Fabric,{map,ready}:Swatch,summer:Vector4) {
  const [kind,u,v,slope,dye,rough,nap,sheen,diffuse=1,reflect=1]=spec
  const [span,pitch,falloff,crossing]=swatches[kind]
  const mapped=u!==0
  const stocking=m.name==='Office · Stocking'
  const varying=mapped?'varying vec4 loomUV;':'varying vec3 loomSite; varying vec3 loomAxis;'
  const site=mapped?'loomUV=vec4(uv,position.xy+position.z*vec2(.73,-.28));':'loomSite=position; loomAxis=normal;'
  const pattern=spec===satin?1:0
  const light=spec===poplin?new Vector4(sheen,0,16,.46):new Vector4(sheen,pattern,falloff,crossing)
  const shaderUniforms={
    loomMap:{value:map},loomScale:{value:new Vector4(u/span,v/span,1000/span,span/pitch)},
    loomBalance:{value:new Vector2(diffuse,reflect)},loomReady:ready,
    loomSurface:{value:new Vector4(slope,dye,rough,nap)},loomLight:{value:light},loomWash:{value:summer},
  }
  m.customProgramCacheKey=()=>stocking?'nylon':mapped?'cloth-uv':'cloth-rest'
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,shaderUniforms)
    shader.vertexShader=varying+'\nuniform vec4 loomWash;\n'+shader.vertexShader
      .replace('#include <color_vertex>','#include <color_vertex>\n'+site+'\n'+wash)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>',
        '#include <lights_physical_pars_fragment>\n'+varying+uniforms+thread+'\n'+direct+'\n')
      .replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n'+space+(mapped?chart:projection)+
        'loomSlub*=loomReady; loomExposure*=loomReady; loomSlope*=loomReady;\n'+finish+(stocking?nylon:'')+fibres)
      .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n'+energy+
        (stocking?'reflectedLight.directSpecular*=.62*(.86+.32*loomEdge*sqrt(loomEdge));\nreflectedLight.indirectSpecular*=.62;\n':''))
  }
}

export function createFabric(){
  const loader=new TextureLoader()
  const maps=new Map<Yarn,Swatch>()
  const materials=new Map<MeshStandardMaterial,MeshStandardMaterial>()
  const originals=new Map<SkinnedMesh,{source:SkinnedMesh['material'],applied:SkinnedMesh['material']}>()
  const changes:((on:boolean)=>void)[]=[]
  let sun=false

  function grain(kind:Yarn) {
    const existing=maps.get(kind)
    if(existing)return existing
    // Until a tile arrives, render the authored GLB channels unperturbed.
    const ready={value:0}
    const map=loader.load(import.meta.env.BASE_URL+'cloth/'+kind+'.png',()=>{ready.value=1})
    map.flipY=false
    map.wrapS=map.wrapT=RepeatWrapping
    map.anisotropy=4
    const tile={map,ready}
    maps.set(kind,tile)
    return tile
  }

  function prepare(source:MeshStandardMaterial) {
    const cached=materials.get(source)
    if(cached)return cached
    const name=source.name
    const spec=fabrics[name],layer=coats[name]
    if(!spec&&!layer)return source
    // The Nocturne nail meshes share two GLTF materials with the trim.
    // Only the dressed meshes point at these clones.
    const m=layer?coat(source,layer):source.clone()
    materials.set(source,m)
    const state=new Vector4(1,1,1,0)
    if(spec)textile(m,spec,grain(spec[0]),state)
    const key=name.startsWith('Aster · ')?name.slice(8):''
    const dye=dyes[key]
    if(dye) {
      const [r,g,b,rough,depth]=dye
      const colour=new Color(r,g,b).multiply(source.color)
      const mode=key==='Worn twill'?1:key==='Binding'?2:0
      state.set(1/r,1/g,1/b,0)
      const update=(on:boolean)=>{
        m.color.copy(on?colour:source.color)
        state.w=on?mode:0
        if(rough!==undefined)m.roughness=on?rough:source.roughness
        if(depth!==undefined){
          const s=source.normalScale
          m.normalScale.set(on?Math.sign(s.x)*depth:s.x,on?Math.sign(s.y)*depth:s.y)
        }
      }
      changes.push(update)
      if(sun)update(true)
    }
    return m
  }

  function apply(mesh:SkinnedMesh){
    if(originals.has(mesh)||/Manicure|Toenails/.test(mesh.name)||/Manicure|Toenails/.test(mesh.parent?.name??''))return
    const old=mesh.material
    const next=Array.isArray(old)
      ?old.map(m=>m instanceof MeshStandardMaterial?prepare(m):m)
      :old instanceof MeshStandardMaterial?prepare(old):old
    if(old===next||(Array.isArray(old)&&Array.isArray(next)&&next.every((m,i)=>m===old[i])))return
    originals.set(mesh,{source:old,applied:next})
    mesh.material=next
  }
  function summer(on:boolean) {
    if(sun===on)return
    sun=on
    for(const update of changes)update(on)
  }
  function dispose() {
    for(const [mesh,{source,applied}] of originals)if(mesh.material===applied)mesh.material=source
    for(const mat of materials.values())mat.dispose()
    for(const tile of maps.values())tile.map.dispose()
    originals.clear()
    materials.clear()
    maps.clear()
    changes.length=0
    sun=false
  }
  return {apply,summer,dispose}
}
