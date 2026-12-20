import type { Obstacle } from './controller'

type Axis={x:number,y:number,z:number}
// Sweep a padded camera rather than only clipping the camera's center, so
// the near plane cannot peek through edges at a steep or diagonal view.
export function clipDistance(start: Axis, ray: Axis, max: number, boxes: readonly Obstacle[]) {
  let end=max
  const pad=.115
  function axis(origin: number, v: number, lo: number, hi: number) {
    if (v>.00001) end=Math.min(end,(hi-pad-origin)/v)
    if (v<-.00001) end=Math.min(end,(lo+pad-origin)/v)
  }
  axis(start.x,ray.x,-10,10)
  axis(start.y,ray.y,0,4.57)
  axis(start.z,ray.z,-8,8)
  for (const box of boxes) {
    let near=-Infinity, far=Infinity
    for (let a=0;a<3;a++) {
      const p=a===0 ? start.x-box.x : a===1 ? start.z-box.z : start.y-box.height*.5
      const d=a===0 ? ray.x : a===1 ? ray.z : ray.y
      const half=(a===0 ? box.halfX : a===1 ? box.halfZ : box.height*.5)+pad
      if (Math.abs(d)<1e-6) {
        if (Math.abs(p)>half) {far=-Infinity;break}
        continue
      }
      const l=(-half-p)/d,h=(half-p)/d
      near=Math.max(near,Math.min(l,h))
      far=Math.min(far,Math.max(l,h))
      if (near>far) break
    }
    if (near<=far && near>=0 && far>0) end=Math.min(end,near)
  }
  return Math.max(.045,end)
}
