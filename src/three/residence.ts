import { Group, InstancedMesh, Mesh, type Material } from 'three'
import { travertine } from './residence/floor'
import type { Obstacle } from '../controller'
import { Drawing } from './residence/geometry'
import { finishes } from './residence/finishes'
import { interior } from './residence/interior'
import { furniture } from './residence/furniture'
import { skyline } from './residence/skyline'
import { unpackLightmap } from './residence/bounce'
import { clearances, footprint } from './residence/layout'

export function createResidence() {
  const group=new Group()
  group.name='Residence'
  const m=finishes()
  const draw=new Drawing()
  const transit=skyline(draw,m,group)
  function update(seconds:number) {
    m.airTime.value=seconds
    transit(seconds)
  }
  interior(draw,m)
  furniture(draw,m)
  unpackLightmap(draw,m)
  const floor=travertine(m.stone)
  const parts=draw.meshes()
  // Draw the distant skyline after the floor and walls. The depth buffer
  // then rejects the panorama behind stonework even on an oblique orbit.
  const exterior=[m.outer,m.city,m.district,m.towers]
  for(const mesh of parts)if(exterior.some(mat=>mat===mesh.material))mesh.renderOrder=1
  group.add(...parts,floor)
  const obstacles:Obstacle[]=[...Object.values(footprint),...clearances].map(box=>({...box}))
  function dispose() {
    const used=new Set<Material>()
    group.traverse(o=>{
      if(o instanceof Mesh) {
        o.geometry.dispose()
        if(o instanceof InstancedMesh)o.dispose()
        if(o!==floor)used.add(o.material)
      }
    })
    used.forEach(mat=>mat.dispose())
    floor.dispose()
    m.releaseMaps()
    group.clear()
  }
  update(0)
  m.light('warm')
  return {group,obstacles,light:m.light,update,dispose,ready:m.ready}
}
