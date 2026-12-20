import { BufferGeometry, BufferAttribute, Float32BufferAttribute, Mesh, type Material } from 'three'

export type V = [number, number, number]
export type Tone = number | V
export const tau = Math.PI * 2
export const add = (a: V, b: V): V => [a[0]+b[0], a[1]+b[1], a[2]+b[2]]
export const sub = (a: V, b: V): V => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
export const mul = (a: V, k: number): V => [a[0]*k, a[1]*k, a[2]*k]
const cross = (a: V, b: V): V => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
export const unit = (a: V): V => mul(a, 1 / (Math.hypot(...a) || 1))
export const arc = (n: number, point: (t: number) => V) => Array.from({length: n + 1}, (_, i) => point(i / n))
export function seed(value: number) {
  return () => ((value = Math.imul(1664525, value) + 1013904223 | 0) >>> 0) / 4294967296
}

function rotation(angles: number | V) {
  if (typeof angles === 'number' && angles === 0) return (p: V) => p
  const [pitch, yaw, roll] = typeof angles === 'number' ? [0, angles, 0] : angles
  const cx = Math.cos(pitch), sx = Math.sin(pitch)
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const cz = Math.cos(roll), sz = Math.sin(roll)
  return ([x,y,z]: V): V => {
    const a = x*cz - y*sz
    const b = x*sz + y*cz
    const c = b*sx + z*cx
    return [a*cy + c*sy, b*cx - z*sx, c*cy - a*sy]
  }
}

// All static details sharing a finish are submitted in a single draw.
export class Surface {
  readonly pos: number[] = []
  readonly norm: number[] = []
  readonly uv: number[] = []
  readonly colors: number[] = []
  readonly idx: number[] = []
  readonly grids: [number, number, number][] = []
  lightUV?: Float32Array

  vertex(p: V, n: V, u: number, v: number, tint: Tone, alpha = 1) {
    this.pos.push(...p)
    this.norm.push(...n)
    this.uv.push(u, v)
    if (typeof tint === 'number') this.colors.push(tint, tint, tint, alpha)
    else this.colors.push(...tint, alpha)
  }

  grid(columns: number, rows: number, flip = false) {
    let start = this.pos.length / 3 - columns * rows
    this.grids.push([start,columns,rows])
    for (let r = 1; r < rows; r++, start += columns) {
      for (let col = 0; col < columns - 1; col++) {
        const a = start + col, b = a + columns
        if (!flip) this.idx.push(a, a + 1, b, a + 1, b + 1, b)
        else this.idx.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
  }

  mesh(material: Material, prefix: string) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(this.pos,3))
    geometry.setAttribute('normal',new Float32BufferAttribute(this.norm,3))
    geometry.setAttribute('uv',new Float32BufferAttribute(this.uv,2))
    if(this.lightUV) geometry.setAttribute('uv1',new BufferAttribute(this.lightUV,2))
    geometry.setAttribute('color',new Float32BufferAttribute(this.colors,4))
    geometry.setIndex(this.idx)
    geometry.computeBoundingSphere()
    const mesh = new Mesh(geometry,material)
    mesh.name=prefix+material.name
    mesh.matrixAutoUpdate=false
    return mesh
  }
}

export class Drawing {
  readonly surfaces: Map<Material, Surface>
  private readonly origin: V
  private readonly rotate: (v: V) => V

  constructor(origin: V = [0,0,0], yaw = 0, surfaces = new Map<Material, Surface>()) {
    this.origin = origin
    this.rotate = rotation(yaw)
    this.surfaces = surfaces
  }

  // Coordinates for an entire wall run left to right, up and into the wall.
  wall(center: V, yaw: number) {
    return new Drawing(center, yaw, this.surfaces)
  }

  private batch(material: Material) {
    let result = this.surfaces.get(material)
    if (!result) {
      result = new Surface()
      this.surfaces.set(material, result)
    }
    return result
  }

  private at(v: V) { return add(this.origin, this.rotate(v)) }

  sheet(material: Material, columns: number, rows: number,
        point: (u: number, v: number) => [V, V, Tone, number?, number?, number?], flip = false) {
    const g = this.batch(material)
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
      const u = i / (columns - 1), v = j / (rows - 1)
      const [pos, normal, tint, s = u, t = v, alpha] = point(u, v)
      g.vertex(this.at(pos), this.rotate(normal), s, t, tint, alpha)
    }
    g.grid(columns, rows, flip)
  }

  box(material: Material, center: V, size: V, radius = 0, tint: Tone = 1, angles: number | V = 0) {
    const g = this.batch(material)
    const h = mul(size, 0.5)
    const r = Math.min(radius, Math.min(...h) * 0.999)
    const rotate = rotation(angles)
    const coords = h.map(d => {
      if (!r) return [-d,d]
      if (r < 0.034) return [-d, -d+r, d-r, d]
      return [-d,-d+r*.43,-d+r,d-r,d-r*.43,d]
    })
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const u = (i + 1) % 3, v = (i + 2) % 3
      for (const b of coords[v]) for (const a of coords[u]) {
        const point: V = [0,0,0], normal: V = [0,0,0]
        point[i] = s * h[i]
        point[u] = a
        point[v] = b
        normal[i] = s
        let result = point, n = normal
        if (r) {
          const inset: V = [0,0,0]
          for (let d = 0; d < 3; d++) inset[d] = Math.max(-h[d]+r, Math.min(h[d]-r, point[d]))
          n = unit(sub(point, inset))
          result = add(inset, mul(n, r))
        }
        const p = add(center, rotate(result))
        g.vertex(this.at(p), this.rotate(rotate(n)), i === 0 ? p[2] : p[0], i === 1 ? p[2] : p[1], tint)
      }
      g.grid(coords[u].length, coords[v].length, s < 0)
    }
  }

  // Parallel-transported frames keep a fine metallic edge continuous through tight bends.
  tube(material: Material, path: V[], radius: number | ((t: number) => number), tint: Tone = 1, sides = 8) {
    const g = this.batch(material)
    let across: V | undefined
    let distance = 0
    for (let i = 0; i < path.length; i++) {
      const p = path[i]
      if (i) distance += Math.hypot(...sub(p, path[i - 1]))
      const tangent = unit(sub(path[Math.min(i+1, path.length-1)], path[Math.max(i-1,0)]))
      const guide: V = across ?? (Math.abs(tangent[1]) > .95 ? [1,0,0] : [0,1,0])
      const up = unit(cross(tangent, guide))
      across = unit(cross(up, tangent))
      const r = typeof radius === 'number' ? radius : radius(i / (path.length-1))
      for (let s = 0; s <= sides; s++) {
        const a = tau * s / sides
        const n = add(mul(across, Math.cos(a)), mul(up, Math.sin(a)))
        g.vertex(this.at(add(p, mul(n, r))), this.rotate(n), a * r, distance, tint)
      }
    }
    g.grid(sides + 1, path.length)
  }

  lathe(material: Material, center: V, profile: [number,number][], tint: Tone = 1, sides = 32) {
    const g = this.batch(material)
    for (let i = 0; i < profile.length; i++) {
      const [r, y] = profile[i]
      const [r0, y0] = profile[Math.max(i-1, 0)], [r1, y1] = profile[Math.min(i+1, profile.length-1)]
      const [nr, ny] = unit([y1-y0, r0-r1, 0])
      for (let s = 0; s <= sides; s++) {
        const a = tau * s / sides, cos = Math.cos(a), sin = Math.sin(a)
        const p: V = [r*cos, y, r*sin]
        g.vertex(this.at(add(center, p)), this.rotate([nr*cos,ny,nr*sin]), a*r, y, tint)
      }
    }
    g.grid(sides + 1, profile.length, true)
  }

  meshes(prefix = 'Residence / ') {
    return Array.from(this.surfaces, ([mat, geometry]) => geometry.mesh(mat, prefix))
  }
}
