import { BufferAttribute, DoubleSide, MathUtils, MeshStandardMaterial, SkinnedMesh, Vector2, Vector4 } from 'three'

// The narrow ribbons carry paired vertices at five stations, from root
// (v=1) to tip (v=0). UV.x encodes their half-width in millimetres.
// Shape the short, tapered groups once, including each blink target.
function feather(mesh:SkinnedMesh,brow:boolean,lower:boolean){
  const g=mesh.geometry
  const {position:p,uv}=g.attributes
  const pigment=new Float32Array(p.count)
  const layers=[p,...(g.morphAttributes.position??[])]
  const smooth=MathUtils.smoothstep
  let seed=3029
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  for(let i=0;i<p.count;){
    const x=Math.abs(p.getX(i))*1000
    const outer=smooth(x,39,46.4),inner=1-smooth(x,16,22.5)
    if(Math.abs(uv.getX(i)-.5)<.0001||uv.getY(i)<.999||i+10>p.count){
      // The solid liner fades into both corners of the eyelid.
      pigment[i++]=.88*(1-.68*outer)*(1-.56*inner)
      continue
    }
    const tone=brow?.69+.28*random():lower?.39+.56*random():.68+.32*random()
    const gain=brow?tone*(1-.44*smooth(x,43,52)):
      tone*(1-.36*outer)*(1-.38*inner)
    const shrink=brow?0:lower?.11+.31*random():.024+.125*random()+.09*outer
    const flick=brow?0:(random()-.5)*(lower?.00054:.00040)
    for(let j=0;j<10;j++){
      const k=i+j
      const t=1-uv.getY(k)
      pigment[k]=gain*(1-.25*t*t)
      if(!t||brow)continue
      const root=i+(j&1)
      for(const layer of layers){
        const dx=layer.getX(k)-layer.getX(root)
        const dy=layer.getY(k)-layer.getY(root)
        const dz=layer.getZ(k)-layer.getZ(root)
        layer.setXYZ(k,layer.getX(k)-shrink*dx+(layer===p?flick*t*t:0),
          layer.getY(k)-shrink*dy,layer.getZ(k)-shrink*dz)
      }
    }
    i+=10
  }
  g.setAttribute('pigment',new BufferAttribute(pigment,1))
}

const viewport=new Vector4(),halfFrame=new Vector2()
export function trim(mesh:SkinnedMesh){
  const m=mesh.material as MeshStandardMaterial
  m.side=DoubleSide
  m.forceSinglePass=true
  m.transparent=true
  m.depthWrite=false
  mesh.renderOrder=42
  if(m.name.endsWith('waterline')){
    m.color.setRGB(.432,.176,.148)
    m.roughness=.51
    m.opacity=.54
    mesh.renderOrder=41
    return
  }
  const brow=m.name.startsWith('Brows')
  const lower=m.name.endsWith('sepia')
  feather(mesh,brow,lower)
  m.opacity=brow?.88:lower?.69:.97
  m.envMapIntensity=.14
  m.color.multiplyScalar(brow?.68:.59)
  mesh.onBeforeRender=renderer=>{
    renderer.getCurrentViewport(viewport)
    halfFrame.set(.5*viewport.z,.5*viewport.w)
  }
  m.customProgramCacheKey=()=>brow?'brow':'lash'
  m.onBeforeCompile=shader=>{
    shader.uniforms.halfFrame={value:halfFrame}
    shader.vertexShader='uniform vec2 halfFrame;attribute float pigment;varying vec3 ribbon;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',`#include <project_vertex>
      float edge=uv.x-.5;
      ribbon=vec3(0.,-1.,pigment);
      if(abs(edge)>.0001){
        // Follow the bone axes as the face turns. Expose a small, round
        // cross section rather than dropping the hair at a profile view.
        vec3 localWidth=mat3(modelViewMatrix)*mat3(skinMatrix)*vec3(${brow?'0.,1.':'1.,0.'},0.);
        vec3 width=localWidth*edge*.001;
        ${brow?'':`float side=dot(localWidth,normalize(-mvPosition.xyz));
        float depth=-.24*side*smoothstep(.61,.96,abs(side))*edge*.001;
        vec3 profile=normalize(transformedNormal)*depth*mix(-.55,1.,smoothstep(-.55,0.,normal.z));
        width+=profile;
        gl_Position+=projectionMatrix*vec4(profile,0.);`}
        vec4 d=projectionMatrix*vec4(width,0.);
        float w=max(gl_Position.w,.0001);
        vec2 dp=(d.xy-gl_Position.xy*d.w/w)*halfFrame/w;
        float h=length(dp);
        gl_Position.xy+=.72*w*dp/(max(h,.00001)*halfFrame);
        ribbon.xy=vec2(sign(edge)*(h+.72),h);
      }`)
    shader.fragmentShader='varying vec3 ribbon;\n'+shader.fragmentShader.replace(
      '#include <alphatest_fragment>',`float grad=length(vec2(dFdx(ribbon.x),dFdy(ribbon.x)));
      diffuseColor.a*=ribbon.z;
      if(ribbon.y>=0.) {
        float coverage=1./max(1.,grad);
        float width=ribbon.y*coverage;
        diffuseColor.a*=clamp(min(2.*width,width+.5-abs(ribbon.x)*coverage),0.,1.);
      }
      #include <alphatest_fragment>`)
  }
}
