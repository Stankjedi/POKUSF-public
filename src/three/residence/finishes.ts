import {
  DoubleSide, LinearFilter, MeshBasicMaterial, MeshStandardMaterial, MirroredRepeatWrapping,
  RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture, Vector3,
} from 'three'
import sky from './sky.glsl?raw'

export type Preset = 'neutral' | 'warm' | 'neon'
export type Finishes = ReturnType<typeof finishes>

// The atlas stores linear RGB visibility and coloured spill from the coves.
// A value of 102/255 represents a fully exposed, unlit patch of the material.
const illumination = /* glsl */ `
  vec3 irradianceRoom = texture2D(aoMap, vAoMapUv).rgb * 2.5;
  float spill=smoothstep(.34,1.83,dot(irradianceRoom,vec3(.22,.64,.14)));
  vec3 incidentRoom = irradianceRoom*coveColour*(.78+.24*spill);
  reflectedLight.indirectDiffuse *= incidentRoom;
  reflectedLight.directDiffuse *= incidentRoom;
  vec3 polishedRoom = mix(vec3(.08),min(vec3(1.42),incidentRoom),.92);
  reflectedLight.indirectSpecular *= polishedRoom;
  reflectedLight.directSpecular *= polishedRoom;
`

export function finishes() {
  const loader = new TextureLoader()
  const textures:Texture[]=[]
  const load:Promise<void>[]=[]
  const coveColour = {value:new Vector3(1,1,1)}
  const afterDark = {value:0}
  const airTime = {value:0}
  function map(name:string, colour=true, scale?:[number,number]) {
    const url=import.meta.env.BASE_URL+'room/'+name+'.png'
    let texture!:Texture
    load.push(new Promise<void>((resolve,reject)=>{
      texture=loader.load(url,()=>resolve(),undefined,()=>reject(new Error('실내 재질을 열 수 없습니다. '+url)))
    }))
    if(colour)texture.colorSpace=SRGBColorSpace
    texture.anisotropy=8
    if(scale){
      texture.wrapS=texture.wrapT=name==='walnut'?MirroredRepeatWrapping:RepeatWrapping
      texture.repeat.set(...scale)
    }
    textures.push(texture)
    return texture
  }
  const indirect = map('indirect',false)
  indirect.channel=1
  indirect.generateMipmaps=false
  indirect.minFilter=LinearFilter
  indirect.anisotropy=1

  function paint(name:string,colour:string,metalness:number,roughness:number,texture:Texture|null=null) {
    const m=new MeshStandardMaterial({
      name,color:colour,metalness,roughness,vertexColors:true,map:texture,aoMap:indirect,
    })
    m.onBeforeCompile=shader=>{
      shader.uniforms.coveColour=coveColour
      shader.fragmentShader='uniform vec3 coveColour;\n'+shader.fragmentShader.replace('#include <aomap_fragment>',illumination)
    }
    return m
  }
  const steel=paint('Satin graphite','#495260',.63,.39)
  const ebony=paint('Shadow joint','#242936',.35,.46)
  const bronze=paint('Brushed champagne','#e7bc85',.73,.31)
  const alabaster=paint('Ivory enamel','#e6ded0',.15,.4)
  const pearl=paint('Limestone ceramic','#eee9e1',.035,.6)
  const clay=paint('Glazed porcelain','#e9e8e2',.04,.22)
  const wood=paint('Walnut','#ffe6ce',.08,.46,map('walnut',true,[.72,.175]))
  const fabric=paint('Brushed linen','#f0ebe2',.01,.91,map('twill',true,[2.4,2.4]))
  const leaves=new MeshStandardMaterial({name:'Jade',color:'#547d62',metalness:.01,roughness:.69,
    vertexColors:true,side:DoubleSide})
  leaves.onBeforeCompile=shader=>{
    shader.uniforms.airTime=airTime
    shader.vertexShader='uniform float airTime; varying vec2 leaf;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      leaf=uv;
      float breeze=airTime*1.79+dot(position,vec3(2.1,.52,1.63));
      float tip=uv.y*uv.y*smoothstep(.82,1.8,position.y);
      transformed.xz+=tip*vec2(.0031*sin(breeze),.0017*sin(breeze*1.21));
    `)
    shader.fragmentShader='varying vec2 leaf;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float edge=abs(leaf.x-.5);
      float spine=1.-smoothstep(.006,.035,edge);
      float highlight=.5+.5*cos(42.*(leaf.y-edge*.25));
      float detail=1.-smoothstep(.03,.17,fwidth(leaf.y));
      diffuseColor.rgb*=.88+.19*leaf.y+detail*(.29*spine+.062*highlight);
    `)
  }

  const emit=(name:string,texture:Texture|null=null)=>new MeshBasicMaterial({
    name,vertexColors:true,map:texture,fog:false,
  })
  const lamps=emit('Opal glass')
  const line=emit('Frosted edge')
  const porcelain=emit('Gold light')
  porcelain.color.setRGB(3.25,1.84,.81)
  const landscape=emit('Nocturne',map('nocturne'))
  const groundMap=map('district')
  function exterior(name:string,texture:Texture|null,tag?:string) {
    const m=emit(name,texture)
    if(tag)m.defines={[tag]:1}
    m.onBeforeCompile=shader=>{
      shader.uniforms.afterDark=afterDark
      if(tag==='DISTANT_HORIZON')shader.uniforms.lowerDistrict={value:groundMap}
      shader.vertexShader='varying vec3 roomPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec4 worldRoom=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          worldRoom = instanceMatrix*worldRoom;
        #endif
        roomPoint = (modelMatrix*worldRoom).xyz;
      `)
      shader.fragmentShader=shader.fragmentShader.replace('void main() {',sky+'\nvoid main() {')
        .replace('#include <color_fragment>','#include <color_fragment>\n diffuseColor=vec4(glazing(cityColour(diffuseColor)),1.);')
    }
    return m
  }
  const city=exterior('Elysium',map('elysium'),'DISTANT_HORIZON')
  const district=exterior('Lower city',groundMap,'DISTRICT')
  const outer=exterior('Harbour',null,'HARBOUR')
  const towers=exterior('Sky gardens',map('aerie',true,[1,1]))
  const stone=new MeshStandardMaterial({name:'Silver travertine',map:map('travertine'),aoMap:map('bounce'),
      roughness:.42,metalness:.035})
  function light(preset:Preset) {
    const warm=preset==='warm',neon=preset==='neon'
    afterDark.value=neon?1:0
    coveColour.value.set(neon?.66:warm?1.04:.99,neon?.53:.98,neon?.91:warm?.90:1)
    lamps.color.setRGB(2.8,neon?.81:warm?1.74:2.07,neon?1.86:warm?.90:1.47)
    line.color.setRGB(neon?.16:.94,neon?1.64:1.72,2.38)
    for(const m of [city,district,towers])m.color.setRGB(warm?.87:.94, .93,1.02)
    landscape.color.setRGB(neon?.72:.96,neon?.53:.91,neon?.89:.82)
    stone.color.setRGB(neon?.255:.62,neon?.235:warm?.615:.65,neon?.365:warm?.598:.706)
  }
  return {steel,ebony,bronze,alabaster,pearl,clay,wood,fabric,leaves,lamps,line,porcelain,
    city,district,outer,towers,landscape,stone,light,airTime,ready:Promise.all(load).then(()=>{}),
    releaseMaps:()=>textures.forEach(t=>t.dispose())}
}
