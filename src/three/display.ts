import {
  ACESFilmicToneMapping, Color, DirectionalLight, Group, HalfFloatType, HemisphereLight, LinearMipmapLinearFilter,
  Mesh, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial,
  ShadowMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Actor } from './actor'
import { createResidence } from './residence'
import type { Preset } from './residence/finishes'

const up=new Vector3(0,1,0)
const quadVertex=`varying vec2 screen;
void main(){screen=uv;gl_Position=vec4(position.xy,0.,1.);}`
const backdrop=`varying vec2 screen;
uniform sampler2D plate;
uniform vec2 texel;
uniform float level;
uniform float studio;
void main(){
  vec2 d=screen-.5;
  vec3 c;
  if(studio>0.){
    vec3 low=vec3(.058,.079,.111);
    c=mix(low,vec3(.268,.325,.392),.91*exp(-2.68*dot(d*vec2(1.25,.9),d*vec2(1.25,.9))));
    c+=vec3(.068,.045,.032)*exp(-13.*dot(d+vec2(.22,-.17),d+vec2(.22,-.17)));
    c*=.72+.31*smoothstep(.01,.26,screen.y);
  }else{
    // The optical background is rendered in floating-point scene space.
    // Reconstruct a soft aperture from a mip footprint before film mapping.
    vec2 stepPx=texel*exp2(level)*.86;
    vec2 u=vec2(stepPx.x,0.),v=vec2(0.,stepPx.y);
    c=textureLod(plate,screen,level).rgb*.2;
    c+=.1*(textureLod(plate,screen+u,level).rgb+textureLod(plate,screen-u,level).rgb);
    c+=.1*(textureLod(plate,screen+v,level).rgb+textureLod(plate,screen-v,level).rgb);
    c+=.1*(textureLod(plate,screen+(u+v)*.72,level).rgb+textureLod(plate,screen-(u+v)*.72,level).rgb);
    c+=.1*(textureLod(plate,screen+(u-v)*.72,level).rgb+textureLod(plate,screen-(u-v)*.72,level).rgb);
    c*=.88-.28*dot(d,d);
  }
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

function contacts(actor:Actor,studioShadow:ShadowMaterial){
  const group=new Group(),plane=new PlaneGeometry(1,1)
  const floor=new Mesh(plane,studioShadow)
  floor.scale.set(7,7,1)
  floor.rotation.x=-Math.PI/2
  floor.receiveShadow=true
  group.add(floor)
  const blobs=['l','r'].map(side=>{
    const foot=actor.skeleton.getBoneByName('foot_'+side)!
    const toe=actor.skeleton.getBoneByName('ball_'+side)!
    const material=new ShaderMaterial({
      transparent:true,depthWrite:false,uniforms:{gain:{value:.6}},
      vertexShader:`varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float gain;varying vec2 v;
      void main(){
        float q=dot(v,v);
        float a=exp(-22.*q)*.43+exp(-56.*q)*.38;
        gl_FragColor=vec4(.052,.047,.072,gain*a);
      }`,
    })
    const blob=new Mesh(plane,material)
    blob.rotation.order='YXZ'
    blob.rotation.x=-Math.PI/2
    blob.renderOrder=1
    group.add(blob)
    return {foot,toe,blob}
  })
  const a=new Vector3(),b=new Vector3()
  return {group,update(studio:boolean){
    floor.visible=studio
    floor.position.copy(actor.root.position)
    floor.position.y=.0006
    for(const {foot,toe,blob} of blobs){
      a.setFromMatrixPosition(foot.matrixWorld)
      b.setFromMatrixPosition(toe.matrixWorld)
      const gap=Math.max(0,Math.min(a.y-.072,b.y-.011))
      blob.position.lerpVectors(a,b,.51)
      blob.position.y=.0025
      blob.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
      blob.scale.set(.304+gap*.43,.626+gap*.53,1)
      blob.material.uniforms.gain.value=.78/(1+gap*21)
    }
  },dispose(){
    blobs.forEach(b=>b.blob.material.dispose())
    plane.dispose()
  }}
}

export function createDisplay(canvas:HTMLCanvasElement){
  const renderer=new WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance',stencil:false})
  renderer.outputColorSpace=SRGBColorSpace
  renderer.toneMapping=ACESFilmicToneMapping
  renderer.toneMappingExposure=.96
  renderer.autoClear=false
  renderer.info.autoReset=false
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=PCFShadowMap
  renderer.setClearColor(0x9dacba,1)
  const scene=new Scene(),camera=new PerspectiveCamera(28,1,.016,400)
  const sky=new HemisphereLight(0xfff7f4,0xf7dcd4,1.15)
  const key=new DirectionalLight(0xffeee2,2)
  const fill=new DirectionalLight(0xe2ecff,.9)
  const rim=new DirectionalLight(0xd3e5ff,1)
  key.name='key';fill.name='fill';rim.name='rim'
  scene.add(sky,key,fill,rim,key.target,fill.target,rim.target)
  key.castShadow=true
  key.shadow.mapSize.set(2048,2048)
  Object.assign(key.shadow.camera,{left:-1.85,right:1.85,bottom:-1.85,top:1.85,near:.3,far:10})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias=-.00036
  key.shadow.normalBias=.004
  key.shadow.radius=5
  const pmrem=new PMREMGenerator(renderer),environment=new RoomEnvironment()
  const env=pmrem.fromScene(environment,.035)
  scene.environment=env.texture
  scene.environmentIntensity=.4
  environment.dispose();pmrem.dispose()
  const residence=createResidence()
  scene.add(residence.group)
  // Actor.finish commits the pose before drawing. The room moves by
  // instancing and shader uniforms, so the reflection and background can
  // read the same world matrices as the main camera.
  scene.updateMatrixWorld(true)
  scene.matrixWorldAutoUpdate=false
  const backing=new Scene(),ortho=new OrthographicCamera(-1,1,1,-1,0,1)
  const plate=new WebGLRenderTarget(1,1,{type:HalfFloatType,minFilter:LinearMipmapLinearFilter,generateMipmaps:true})
  const uniforms={plate:{value:plate.texture},texel:{value:new Vector2()},level:{value:0},studio:{value:0}}
  const quad=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    uniforms,vertexShader:quadVertex,fragmentShader:backdrop,depthWrite:false,depthTest:false,
  }))
  quad.frustumCulled=false
  backing.add(quad)
  let preset:Preset='neutral'
  function light(next:Preset){
    preset=next
    const warm=next==='warm',night=next==='neon'
    residence.light(next)
    renderer.toneMappingExposure=night?.89:warm?.92:.96
    sky.color.setHex(night?0xddd9ff:warm?0xffede0:0xfff7f4)
    sky.groundColor.setHex(night?0xaf94b9:warm?0xfacdb0:0xf7dcd4)
    sky.intensity=night?.84:1.15
    key.color.setHex(night?0xffdfed:warm?0xffd6ae:0xffeee2)
    fill.color.setHex(night?0x91adff:warm?0xffefea:0xe2ecff)
    rim.color.setHex(night?0xb4ccff:warm?0xffcbaa:0xd3e5ff)
    rim.intensity=night?1.9:warm?1.23:1
    scene.environmentIntensity=night?.3:.4
  }
  let actor:Actor,footprint:ReturnType<typeof contacts>
  const shadow=new ShadowMaterial({color:new Color(0x192135),transparent:true,opacity:.25,depthWrite:false})
  function setActor(next:Actor){
    actor=next
    footprint=contacts(actor,shadow)
    scene.add(actor.root,footprint.group)
    actor.root.traverse(o=>{
      if(o instanceof Mesh)o.castShadow=!o.material?.transparent
    })
  }
  const size=new Vector2()
  function resize(){
    const w=canvas.clientWidth||innerWidth,h=canvas.clientHeight||innerHeight
    const pixel=Math.min(1.3*devicePixelRatio,Math.max(devicePixelRatio,2.5),renderer.capabilities.maxTextureSize/Math.max(w,h))
    if(pixel===renderer.getPixelRatio()&&size.x===Math.floor(w*pixel)&&size.y===Math.floor(h*pixel))return
    renderer.setDrawingBufferSize(w,h,pixel)
    renderer.getDrawingBufferSize(size)
    plate.setSize(size.x,size.y)
    uniforms.texel.value.set(1/size.x,1/size.y)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
  }
  const direction=new Vector3(),lights=[key,fill,rim]
  function illuminate(yaw:number){
    const center=actor.root.position
    for(const light of lights){
      light.target.position.copy(center)
      light.target.position.y=1.13
      if(light===key)direction.set(-.60,.53,1)
      else if(light===fill)direction.set(.77,.28,.72)
      else direction.set(.53,.46,-.9)
      direction.applyAxisAngle(up,yaw)
      light.position.copy(light.target.position).addScaledVector(direction,3.6)
      light.target.updateMatrixWorld()
      light.updateMatrixWorld()
    }
  }
  async function prepare(){
    // Reflections and the optical background render in linear scene space.
    // Queue both variants before waiting so the first orbit can't block on
    // the mirror's character programs.
    renderer.compile(scene,camera)
    renderer.setRenderTarget(plate)
    try{
      await renderer.compileAsync(scene,camera)
    }finally{
      renderer.setRenderTarget(null)
    }
    await renderer.compileAsync(scene,camera)
    // compileAsync doesn't allocate the skin's depth programs or the
    // mirror framebuffer. Draw a floor-facing view under the loader.
    const warm=camera.clone()
    warm.position.set(0,1.45,3.7)
    warm.lookAt(0,.85,0)
    illuminate(0)
    footprint.update(false)
    footprint.group.updateMatrixWorld()
    const room=residence.group.children.filter(o=>o.frustumCulled)
    try{
      // Even props behind this camera need a vertex layout and uniforms
      // on the first pan. Restore normal culling before the opening frame.
      for(const o of room)o.frustumCulled=false
      renderer.clear()
      renderer.render(scene,warm)
    }finally{
      for(const o of room)o.frustumCulled=true
    }
  }
  function render(yaw:number,studio:boolean,blur:number,clear=true){
    if(clear)renderer.info.reset()
    illuminate(yaw)
    footprint.update(studio)
    footprint.group.updateMatrixWorld()
    residence.group.visible=!studio
    const lens=!studio&&blur>.05
    if(lens){
      // Hair and skin remain full-resolution MSAA. Only a defocused
      // environment can use a coarser footprint.
      actor.root.visible=footprint.group.visible=false
      try{
        renderer.setRenderTarget(plate)
        renderer.clear()
        renderer.render(scene,camera)
      }finally{
        renderer.setRenderTarget(null)
        actor.root.visible=footprint.group.visible=true
      }
    }
    renderer.clear()
    if(lens||studio){
      residence.group.visible=false
      uniforms.studio.value=Number(studio)
      uniforms.level.value=Math.max(0,Math.log2(Math.max(1,blur*size.y*.009)))
      renderer.render(backing,ortho)
    }
    // The room and studio floor are the only shadow receivers. With the
    // optical background already complete, neither is in the actor pass.
    const auto=renderer.shadowMap.autoUpdate
    if(lens)renderer.shadowMap.autoUpdate=false
    try{
      renderer.render(scene,camera)
    }finally{
      renderer.shadowMap.autoUpdate=auto
    }
  }
  function dispose(){
    footprint?.dispose();shadow.dispose()
    actor?.dispose();residence.dispose()
    plate.dispose();quad.geometry.dispose();quad.material.dispose()
    key.shadow.dispose();env.dispose()
    renderer.dispose()
  }
  resize()
  light(preset)
  return {renderer,camera,size,scene,residence,light,setActor,resize,prepare,render,dispose}
}
export type Display=ReturnType<typeof createDisplay>
