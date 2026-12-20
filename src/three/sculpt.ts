import { MathUtils, Vector3 } from 'three'
import type { SkinnedMesh } from 'three'

// Metre GLB, millimetre control points. The same field is evaluated for
// skin, tear rim, eyelashes, brows and the inner wall of the mouth.
function ramp(a:number,b:number,x:number) {
  const t=MathUtils.clamp((x-a)/(b-a),0,1)
  return t*t*(3-2*t)
}
function bell(x:number,width:number) { return Math.exp(-(x*x)/(width*width)) }

function offset(p:Vector3,closed:boolean,out:Vector3){
  const x=Math.abs(p.x),s=Math.sign(p.x),y=p.y,z=p.z
  let dx=0,dy=0,dz=0
  if(y>1595){
    const side=ramp(95,120,z)
    // Let the zygomatic contour flow into the temple without carrying
    // the lateral orbital ridge out to the hairline.
    const temple=side*bell(x-54,9.7)*bell(y-1629,17)
    dx-=.86*temple
    dz-=.88*temple
    dz+=.36*bell(x-48.5,12)*bell(y-1615,10.5)*side
    // Relax the forehead above the brow, attenuating its paired ridges.
    dz+=side*bell(y-1669,19)*(.34*bell(x,22)-.26*bell(x-36,14))
    // Round off the lateral corner. Moving it inward also brings it
    // forward along the globe, keeping the sclera behind the eyelid.
    const tail=bell(x-46.7,5.85)*bell(y-1626.9,4.6)*ramp(112,128,z)
    dx-=.64*tail
    dy-=.18*tail
    dz+=.62*tail
    // The upper rim meets the lower one gradually. Carry a small arch
    // into the mobile outer third, including the line of the upper lashes.
    if(!closed){
      const cover=ramp(113,130,z)*bell(y-1630.55,2.38)
      dy-=cover*(.21*bell(x-22.6,6.1)+.46*bell(x-40.2,6.2))
      dz+=.13*cover*bell(x-41.2,6.8)
    }
    if(!closed && x>15.5 && x<46.4 && y<1629){
      const t=(x-15.5)/30.9
      const arc=4*t*(1-t)
      const lid=arc*(.59+.82*t)*ramp(120,132,z)
      const edge=1622.78+.010*(x-29.5)**2
      const under=lid*ramp(-13,-2.2,y-edge)*ramp(3.25,.36,y-edge)
      // The lower edge rolls against the sphere. Supply a small amount
      // of tissue under the lashes rather than exposing a flat white strip.
      dy-=.87*under
      dz+=lid*(.29*bell(y-edge+4.25,3.9)-.14*bell(y-edge,2.2))
    }
  }else if(x<34 && y>1541 && y<1586 && z>122){
    const t=y-1563.3
    const mask=ramp(122,142,z)*ramp(34,24,x)*ramp(22,13,Math.abs(t))
    const bow=.36*bell(x-6.9,4.4)-.38*bell(x,3.9)
    const lipEnd=bell(x-19.7,4.8)
    const taper=ramp(4.1,15.85,x)*ramp(24.5,18.7,x)
    const lower=taper*ramp(.22,3.05,-t)*bell(t+4.37,5.25)
    const upper=taper*ramp(.55,3.6,t)*bell(t-4.28,4.42)
    // Keep the seal shared while thinning both rolls toward the corners.
    dy+=mask*((bow+.18*lipEnd-.082*bell(x-14,3.4))*bell(t,4.4)
             +1.56*lower-.55*upper+.095*lipEnd*bell(t+3,3.3))
    // Shallow dimple around the commissure, a gradual return to cheek
    // volume and two soft, separate arcs at the centre of the lower lip.
    dx+=mask*(.16*lipEnd*bell(t,4.1)-.46*lower)
    dz+=mask*(.35*bell(x-6.4,6.6)*bell(t+3.5,3.6)
             -.72*lower-.43*upper-.22*lipEnd*bell(t,2.4)
             +.18*bell(x-20.1,4.2)*bell(t+5.4,3.6))
  }
  return out.set(s*dx,dy,dz)
}

const da=new Vector3(),db=new Vector3(),a=new Vector3(),b=new Vector3(),test=new Vector3()
const epsilon=.035
function transport(p:Vector3,n:Vector3,closed:boolean){
  // Differentiate in the tangent plane. The inverse-transpose follows
  // the changed surface without mixing normals across UV or lip seams.
  if(Math.abs(n.y)<.83)a.set(-n.z,0,n.x)
  else a.set(0,n.z,-n.y)
  a.normalize()
  b.crossVectors(n,a)
  const push=(u:Vector3)=>{
    offset(test.copy(p).addScaledVector(u,epsilon),closed,da)
    offset(test.copy(p).addScaledVector(u,-epsilon),closed,db)
    u.addScaledVector(da.sub(db),.5/epsilon)
  }
  push(a);push(b)
  n.crossVectors(a,b).normalize()
}

export function fitPortrait(mesh:SkinnedMesh){
  const g=mesh.geometry
  if(g.userData.sculpted)return
  const position=g.getAttribute('position'),normal=g.getAttribute('normal')
  const keys=g.morphAttributes.position??[],shading=g.morphAttributes.normal??[]
  if(keys.length&&!g.morphTargetsRelative)throw new Error('표정 키의 기준 좌표를 확인해 주세요.')
  const left=mesh.morphTargetDictionary?.['Blink.L'],right=mesh.morphTargetDictionary?.['Blink.R']
  const p=new Vector3(),n=new Vector3(),f=new Vector3(),m=new Vector3(),d=new Vector3()
  const face=new Vector3(),baseNormal=new Vector3()
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i).multiplyScalar(1000)
    if(p.z<94 || p.y<1540 || p.y>1719 || Math.abs(p.x)>76)continue
    offset(p,false,face)
    if(face.lengthSq()<1e-10)continue
    n.fromBufferAttribute(normal,i)
    baseNormal.copy(n)
    transport(p,baseNormal,false)
    for(let k=0;k<keys.length;k++){
      const key=keys[k],delta=shading[k]
      const closed=k===(p.x>0?left:right)
      f.fromBufferAttribute(key,i).multiplyScalar(1000).add(p)
      if(!closed&&f.distanceToSquared(p)<1e-11)continue
      offset(f,closed,d)
      if(delta){
        m.fromBufferAttribute(delta,i).add(n)
        transport(f,m,closed)
        m.sub(baseNormal)
        delta.setXYZ(i,m.x,m.y,m.z)
      }
      d.sub(face).multiplyScalar(.001)
      key.setXYZ(i,key.getX(i)+d.x,key.getY(i)+d.y,key.getZ(i)+d.z)
    }
    p.add(face).multiplyScalar(.001)
    position.setXYZ(i,p.x,p.y,p.z)
    normal.setXYZ(i,baseNormal.x,baseNormal.y,baseNormal.z)
  }
  g.userData.sculpted=true
  position.needsUpdate=normal.needsUpdate=true
  for(const attr of [...keys,...shading])attr.needsUpdate=true
  g.computeBoundingBox()
  g.computeBoundingSphere()
}
