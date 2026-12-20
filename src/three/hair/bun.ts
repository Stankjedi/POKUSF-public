import { type SkinnedMesh } from 'three'

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const smooth=(x:number)=>x*x*(3-2*x)

/** Turn the fitted low-knot groom into a high, loosely gathered topknot.
 * Every patch has its own root-to-tip V coordinate. The two sides of the
 * scalp, the open coil and the flyaway ribbons use the same skin and UVs. */
export function highBun(cards:SkinnedMesh[]):SkinnedMesh[]{
  return cards.map(source=>{
    const mesh=source.clone(false)
    mesh.geometry=source.geometry.clone()
    mesh.material=Array.isArray(source.material)?source.material.map(m=>m.clone()):source.material.clone()
    const name=Array.isArray(mesh.material)?mesh.material[0].name:mesh.material.name
    const shell=name.endsWith('base')
    const softness=shell?0:name.endsWith('silk')?.22:name.endsWith('feather')?.55:1
    const geometry=mesh.geometry
    const rest=source.geometry.getAttribute('position')
    const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv')
    let patch=0
    for(let start=0;start<p.count;patch++){
      let end=start+1
      while(end<p.count&&uv.getY(end)>=uv.getY(end-1))end++
      let columns=1
      while(start+columns<end&&uv.getY(start+columns)===uv.getY(start))columns++
      const rows=(end-start)/columns
      const coil=p.getZ(start)<-.016&&rows<=36
      const phase=patch*2.39996+softness*3.4
      const loft=softness*(.24+.76*Math.pow(.5+.5*Math.cos(phase*3.6),3))
      const path=rows===16?.103:rows===18?.28:1
      for(let j=start;j<end;j++){
        const t=uv.getY(j)
        let x=p.getX(j),y=p.getY(j),z=p.getZ(j)
        if(coil){
          // Turn the coil's axis towards the crown. Open the outer loops
          // at staggered heights and return both ends to the same knot.
          const u=x-.001,v=y-1.593,w=z+.049
          const lift=loft*Math.sin(Math.PI*t)
          const stretch=1+.078*Math.sin(phase+t*5.8)*softness+.285*lift
          const side=u*1.32*stretch
          const forward=v*1.33*stretch
          const depth=-w*1.63+.0031*Math.sin(u*150+v*60)+.011*lift
          x=.001+.97*side-.242*forward+.005*lift*Math.cos(phase+t*7)
          y=1.769+.94*depth+.306*forward+.063*side
          z=.004-.31*depth+.915*forward+.232*side
        }else{
          // Use the skull as a curved support. Every coincident point on
          // the centre seam and the front part must follow the same arc.
          const u=x/.079,v=(y-1.635)/.11,w=(z-.04)/.097
          const angle=Math.atan2(-w,v)
          const back=smooth(clamp((2.74-angle)/.48))
          const turn=clamp((angle+.55)/2.81)
          const crownSweep=1.742*(.26*turn+.74*smooth(turn))*back
          // Side roots straddle the pole of the angular coordinates.
          // Follow their original progress from the ear to the tie here.
          const s=t*path
          const sideSweep=1.714*s*(.66+.34*s)
          const root=rest.getY(start+(j-start)%columns)
          const ridge=smooth(clamp((.82*root+.18*y-1.613)/.074))
          const wave=Math.sin(t*Math.PI)
          const rise=(1-ridge)*smooth(clamp(s/.34))+ridge*smooth(clamp((angle+.55)/.66))*back
          const a=sideSweep+(crownSweep-sideSweep)*ridge+
            loft*.063*wave*rise*Math.cos(5.6*t+phase)
          if(a<.00001)continue
          const sin=Math.sin(a),cos=Math.cos(a)
          const crown=v*cos-w*sin
          const rear=v*sin+w*cos
          const radius=Math.sqrt(u*u+v*v+w*w)
          const volume=.026*wave+loft*wave*(.078+.04*Math.cos(7*t+phase))
          const nape=smooth(clamp((-crown-.21)/.52))
          const fit=.999+.049*smooth(clamp((crown-.06)/.57))-.12*nape+.36*(radius-1)
          const scale=1+rise*((fit+volume)/Math.max(.1,radius)-1)
          x=.079*u*scale+.0031*loft*wave*rise*Math.sin(phase+5.3*t)
          y=1.635+.11*crown*scale
          z=.04+.097*rear*scale
        }
        p.setXYZ(j,x,y,z)
      }
      start=end
    }
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    mesh.boundingBox=geometry.boundingBox!.clone()
    mesh.boundingSphere=geometry.boundingSphere!.clone()
    return mesh
  })
}
