import {
  Box3, Frustum, InstancedBufferGeometry, LinearMipmapLinearFilter, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3,
  type MeshStandardMaterial, type Object3D,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

// The mirror is evaluated through the same perspective as the room. Its mip pyramid
// supplies a soft, anisotropic lobe on the stone. No sampling of the HUD or post stack.
export function travertine(stone:MeshStandardMaterial) {
  const tile=new Reflector(new PlaneGeometry(20,16),{textureWidth:640,textureHeight:360,multisample:0})
  const target=tile.getRenderTarget()
  target.texture.name='Residence / reflected radiance'
  target.texture.generateMipmaps=true
  target.texture.minFilter=LinearMipmapLinearFilter
  const probe=tile.material as ShaderMaterial
  const textureMatrix=probe.uniforms.textureMatrix
  const size={value:new Vector2(1/640,1/360)}
  const enabled={value:0}
  const renderMirror=tile.onBeforeRender
  const frustum=new Frustum()
  const view=new Matrix4()
  const area=new Box3(new Vector3(-10,-.001,-8),new Vector3(10,.001,8))
  const screen=new Vector2()
  const skipped:Mesh[]=[]
  function skipFineStrands(o:Object3D) {
    if(o instanceof Mesh && o.geometry instanceof InstancedBufferGeometry && o.material.transparent) {
      skipped.push(o)
      o.visible=false
    }
  }
  tile.name='Residence / '+stone.name
  tile.rotation.x=-Math.PI*.5
  tile.updateMatrix()
  tile.matrixAutoUpdate=false
  tile.receiveShadow=true
  // Keep Three's camera and clipping implementation, replace its flat overlay
  // with a lit dielectric which can also receive the character's key shadow.
  tile.material=stone
  probe.dispose()
  tile.onBeforeRender=(renderer,scene,camera,geometry,material,group)=>{
    enabled.value=0
    if(scene.overrideMaterial||camera.type!=='PerspectiveCamera')return
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    if(camera.matrixWorld.elements[13]<.018||!frustum.setFromProjectionMatrix(view).intersectsBox(area))return
    renderer.getDrawingBufferSize(screen)
    const scale=Math.min(.36,640/Math.max(screen.x,screen.y))
    const width=Math.max(1,Math.round(screen.x*scale)),height=Math.max(1,Math.round(screen.y*scale))
    if(width!==target.width||height!==target.height){
      target.setSize(width,height)
      size.value.set(1/width,1/height)
    }
    // The opaque silhouette and layered cards survive the blurred reflection.
    // Subpixel transparent instances do not warrant a second strand render.
    scene.traverseVisible(skipFineStrands)
    try {
      renderMirror.call(tile,renderer,scene,camera,geometry,material,group)
      enabled.value=1
    } finally {
      for(const o of skipped)o.visible=true
      skipped.length=0
    }
  }
  stone.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      planeProjection:textureMatrix, planeMap:{value:target.texture}, planePixel:size, planeVisible:enabled,
    })
    shader.vertexShader='uniform mat4 planeProjection; varying vec4 roomClip;\n'+shader.vertexShader
      .replace('#include <project_vertex>',`
        #include <project_vertex>
        roomClip=planeProjection*vec4(position,1.);
      `)
    shader.fragmentShader=`
      uniform sampler2D planeMap;
      uniform vec2 planePixel;
      uniform float planeVisible;
      varying vec4 roomClip;
    `+shader.fragmentShader.replace('#include <aomap_fragment>',`
      vec3 floorLight=texture2D(aoMap,vAoMapUv).rgb;
      reflectedLight.directDiffuse *= floorLight;
      reflectedLight.indirectDiffuse *= floorLight;
      reflectedLight.directSpecular *= .18;
      reflectedLight.indirectSpecular *= .34*floorLight;
    `).replace('#include <opaque_fragment>',`
      if(planeVisible>.5) {
        vec2 reflected=roomClip.xy/roomClip.w;
        float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
        float fade=smoothstep(.08,.45,diffuseColor.g);
        float lod=1.07+grazing*1.35;
        vec2 r=planePixel*exp2(lod)*vec2(.62,1.16);
        vec3 light=textureLod(planeMap,reflected,lod).rgb*.32;
        light+=textureLod(planeMap,reflected+r,lod).rgb*.17;
        light+=textureLod(planeMap,reflected-r,lod).rgb*.17;
        light+=textureLod(planeMap,reflected+vec2(r.x,-r.y),lod).rgb*.17;
        light+=textureLod(planeMap,reflected-vec2(r.x,-r.y),lod).rgb*.17;
        outgoingLight=mix(outgoingLight,min(light,vec3(1.85)),(.048+.35*grazing*grazing)*fade);
      }
      #include <opaque_fragment>
    `)
  }
  return tile
}
