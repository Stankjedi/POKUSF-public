import type { Drawing, Surface } from './geometry'
import type { Finishes } from './finishes'

export const atlasSide = 2560
type Chart = { surface: Surface; start: number; u: number[]; v: number[];
               x: number; y: number; width: number; height: number }

// Use the same arc-length parameterization in the offline light baker and on the Three.js geometry.
// Static topology stays editable and needs neither a second exported mesh nor an unwrap library.
export function unpackLightmap(draw: Drawing, m: Finishes) {
  const charts: Chart[] = []
  for (const material of [m.wood,m.steel,m.ebony,m.bronze,m.alabaster,m.pearl,m.clay,m.fabric]) {
    const surface = draw.surfaces.get(material)
    if (!surface) continue
    const p = surface.pos
    const texcoords = surface.lightUV = new Float32Array(p.length/3*2)
    for (const [start,cols,rows] of surface.grids) {
      const mid = start + Math.floor(cols/2) + Math.floor(rows/2)*cols
      function lengths(count: number, first: number, step: number) {
        const coords = [0]
        for (let i=1; i<count; i++) {
          const f = (first+i*step)*3, k=f-step*3
          coords.push(coords[i-1]+Math.hypot(p[f]-p[k],p[f+1]-p[k+1],p[f+2]-p[k+2]))
        }
        return coords
      }
      const u = lengths(cols,mid-Math.floor(cols/2),1)
      const v = lengths(rows,mid-Math.floor(rows/2)*cols,cols)
      const w = Math.round(u[cols-1]*1e5)/1e5, h = Math.round(v[rows-1]*1e5)/1e5
      if (Math.min(w,h)<.045 || w*h<.014) continue
      const density = w*h>42 ? 17 : w*h>10 ? 25 : 39
      const width = Math.ceil(density*w)+1, height = Math.ceil(density*h)+1
      for (let i=0;i<cols;i++) u[i] /= u[cols-1]
      for (let j=0;j<rows;j++) v[j] /= v[rows-1]
      charts.push({surface,start,u,v,width,height,x:0,y:0})
    }
    // The unoccupied lower corner is neutral for small, polished trim.
    texcoords.fill(.00024)
  }
  const shelves: {x:number;y:number}[] = []
  charts.sort((a,b) => b.height-a.height || b.width-a.width)
  let bottom = 0
  for (const c of charts) {
    let shelf = shelves.find(row => row.x + c.width + 1 <= atlasSide)
    if (!shelf) {
      shelf = {x:1, y:bottom+1}
      shelves.push(shelf)
      bottom += c.height+2
    }
    c.x = shelf.x
    c.y = shelf.y
    shelf.x += c.width+2
    const uv = c.surface.lightUV!
    let offset = c.start*2
    for (const y of c.v) for (const x of c.u) {
      uv[offset++] = (c.x+.5 + x*(c.width-1))/atlasSide
      uv[offset++] = 1-(c.y+.5 + y*(c.height-1))/atlasSide
    }
  }
  if (bottom >= atlasSide) throw new Error('Residence lightmap exceeds atlas height ('+bottom+')')
  return charts
}
