import { MeshStandardMaterial, RepeatWrapping, TextureLoader, Vector3, Vector4 } from 'three'
import type { SkinnedMesh } from 'three'
import direct from './skin/direct.glsl?raw'
import pores from './skin/pores.glsl?raw'
import face from './skin/face.glsl?raw'
import relief from './skin/relief.glsl?raw'
import body from './skin/body.glsl?raw'

// Read the rest chart before morph targets, skinning and world transforms.
// GLTFLoader maps TEXCOORD_2 (groom shelter, thickness) to uv2.
const chart = 'varying vec3 vSkinRest;\n'
const headVertex = chart + `
#ifndef USE_UV2
attribute vec2 uv2;
#endif
varying vec3 vTissue;
varying vec3 vSkinUp;
`
const bodyVertex = chart + 'varying vec3 vSkinAxis;\n'
const headFragment = chart + `
varying vec3 vTissue;
varying vec3 vSkinUp;
uniform sampler2D bodyRelief;
uniform vec3 skinOrigin;
uniform vec4 skinScale;
uniform vec3 skinExpression;
` + pores
const bodyFragment = bodyVertex + relief
const innerWall = `
  skinNormal=nonPerturbedNormal;
  skinSpread=2.35;
  skinTransmission=vec3(0.);
  skinF0=.003;
  skinGrazing=.024;
  skinFilm=0.;
`
const physical = '#include <lights_physical_pars_fragment>'
const surface = '#include <normal_fragment_maps>'
const light = '#include <lights_physical_fragment>'

export function createSkin() {
  const expression = new Vector3()
  const field = new TextureLoader().load(import.meta.env.BASE_URL + 'skin/body-relief.png')
  field.flipY = false
  field.wrapS = field.wrapT = RepeatWrapping
  field.anisotropy = 4
  const origin = new Vector3(0, 1602, 55)
  const scale = new Vector4(1, 1, 1, 0)

  function apply(mesh: SkinnedMesh) {
    const m = mesh.material
    if (!(m instanceof MeshStandardMaterial)) return
    const head = m.name === 'Complexion'
    const inner = m.name === 'Mucosa'
    if (!head && !inner && !m.name.endsWith('Skin')) return
    if (inner) {
      // A sliver of the inner wall is visible at either corner. Match the
      // adjoining mucosa while keeping its roll almost fully diffuse.
      m.color.setRGB(.395, .124, .104)
      m.roughness = .87
    }
    if (head) {
      const { portraitOrigin, portraitAxes, orbitLiftMM } = mesh.userData
      if (portraitOrigin) origin.set(portraitOrigin[0], portraitOrigin[2], -portraitOrigin[1]).multiplyScalar(1000)
      if (portraitAxes) scale.set(1 / portraitAxes[0], 1 / portraitAxes[2], 1 / portraitAxes[1], orbitLiftMM ?? 0)
    }
    m.metalness = 0
    m.customProgramCacheKey = () => head ? 'serin-face' : inner ? 'serin-mucosa' : 'serin-skin'
    m.onBeforeCompile = shader => {
      const uniforms = shader.uniforms
      if (head) {
        uniforms.skinOrigin = { value: origin }
        uniforms.skinScale = { value: scale }
        uniforms.skinExpression = { value: expression }
      }
      if (!inner) uniforms.bodyRelief = { value: field }

      if (!inner) shader.vertexShader = (head ? headVertex : bodyVertex) + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSkinRest=position*1000.;\n' +
        (head ? `
          // A gap can expose the back of the cheek behind the far lip.
          // Classify it once on the undeformed mesh so it follows a smile.
          float innerCheek=(1.-smoothstep(-.24,.17,normal.z))
            *(1.-smoothstep(13.,20.,abs(vSkinRest.y-1563.7)))
            *(1.-smoothstep(33.,39.,abs(vSkinRest.x)))
            *smoothstep(57.,81.,vSkinRest.z)*(1.-smoothstep(137.,142.,vSkinRest.z));
          vTissue=vec3(normal.y, uv2.y, innerCheek);
          #ifdef USE_SKINNING
          vSkinUp=normalize(normalMatrix*skinMatrix[1].xyz);
          #else
          vSkinUp=normalize(normalMatrix[1]);
          #endif
        ` : 'vSkinAxis=normal;'),
      )
      shader.fragmentShader = shader.fragmentShader
        .replace(physical, physical + '\n' + direct + '\n' + (head ? headFragment : inner ? '' : bodyFragment))
        .replace(surface, surface + '\n{\n' + (head ? face : inner ? innerWall : body) + '\n  diffuseColor.rgb *= vec3(.707, .666, .664);\n}')
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          #if defined(USE_ENVMAP) && defined(RE_IndirectDiffuse)
          // A finite studio surrounds the model. Do not count the strongest
          // probe panels a second time as unbounded diffuse emitters.
          iblIrradiance *= .69 / (1. + .56 * luminance(iblIrradiance));
          #endif
        `)
        .replace(light, light + `
          // The skin/air boundary reflects less light than generic plastic.
          material.specularColor = vec3(skinF0);
          material.specularColorBlended = material.specularColor;
          // The broad distribution of skin slopes softens the grazing
          // reflection, especially around the shoulder and the nose.
          material.specularF90 = .405 * skinGrazing;
        `)
    }
    m.needsUpdate = true
  }
  return {
    apply,
    update(leftBlink: number, rightBlink: number, smile: number) {
      expression.set(leftBlink, rightBlink, smile)
    },
    dispose() { field.dispose() },
  }
}
