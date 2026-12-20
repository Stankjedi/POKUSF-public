import { MeshStandardMaterial, Vector3, type SkinnedMesh } from 'three'
import frame from './eyes/frame.glsl?raw'
import iris from './eyes/iris.glsl?raw'
import film from './eyes/film.glsl?raw'

const coordinates = `
varying vec3 vGlobeMM;
varying vec3 vEyeView;
varying vec3 vCapNormal;
varying vec2 vOrbitMM;
`
const begin = '#include <begin_vertex>'
const normal = '#include <beginnormal_vertex>'
const project = '#include <project_vertex>'
const pigment = '#include <color_fragment>'
const physical = '#include <lights_physical_fragment>'
const finish = '#include <opaque_fragment>'

export function createEyes() {
  const expression = new Vector3()
  const fitted = new Map<SkinnedMesh, { source: MeshStandardMaterial, lens: MeshStandardMaterial }>()

  function apply(mesh: SkinnedMesh) {
    const source = mesh.material
    if (!(source instanceof MeshStandardMaterial) || source.name !== 'Cornea' || fitted.has(mesh)) return
    const head = mesh.skeleton.bones.findIndex(bone => bone.name === 'head')
    if (head < 0) return

    // Both eyes are one primitive. Keep the GLB's vertex pigment and the
    // two independent gaze joints, sharing a single shader and draw call.
    const lens = source.clone()
    lens.roughness = .19
    lens.customProgramCacheKey = () => 'serin-cornea'
    lens.onBeforeCompile = shader => {
      shader.uniforms.eyeHead = { value: head }
      shader.uniforms.eyeExpression = { value: expression }
      shader.vertexShader = coordinates + 'uniform float eyeHead;\n' +
        shader.vertexShader.replace(normal, normal + `
          const vec3 mm = 1000.0 / vec3(.965, 1.039, 1.015);
          vec3 pivot = vec3(sign(position.x) * .03033960, 1.62842177, .1169558);
          vGlobeMM = (position - pivot) * mm;
          // The exported cap ends on an open 18-micron ring. Close only
          // that first ring at the optical pole, before the gaze transform.
          bool poleVertex = vGlobeMM.z > 19. && dot(vGlobeMM.xy,vGlobeMM.xy) < .001;
          if (poleVertex) {
            vGlobeMM.xy = vec2(0.);
            objectNormal = vec3(0.,0.,1.);
          }
        `).replace(begin, begin + '\nif (poleVertex) transformed.xy = pivot.xy;')
          .replace(project, project + '\n' + frame)
      shader.fragmentShader = coordinates + 'uniform vec3 eyeExpression;\n' +
        shader.fragmentShader.replace(pigment, pigment + '\n' + iris)
          .replace(physical, physical + `
            // Normal incidence reflectance at the corneal boundary, IOR 1.376.
            material.specularColor = vec3(.02504);
            material.specularColorBlended = material.specularColor;
          `)
          .replace(finish, film + '\n' + finish)
    }
    fitted.set(mesh, { source, lens })
    mesh.material = lens
  }

  return {
    apply,
    update(leftBlink: number, rightBlink: number, smile: number) {
      expression.set(leftBlink, rightBlink, smile)
    },
    dispose() {
      for (const [mesh, { source, lens }] of fitted) {
        if (mesh.material === lens) mesh.material = source
        lens.dispose()
      }
      fitted.clear()
    },
  }
}
