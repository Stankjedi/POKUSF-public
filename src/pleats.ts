
import { Matrix } from '@babylonjs/core/Maths/math.vector'
import { Correction, type FitMesh } from './three/figure/response'
import type { PoseRig } from './three/motion/rig'
import { clamp, smooth, slope } from './movement'

const front=['Hem.Left','Hem.Right']
const boxPleat='Hem.Back'

/** Fold the moving side of the wrap. The front edges are independent.
 * The box pleat is shared across the seat, including its inner tape. */
export function pleatTargets(mesh:FitMesh,rest:Float32Array,n:Float32Array,out:Correction[],sides:Int8Array){
  if(mesh.name!=='Daily · Studio · Skirt'&&mesh.name!=='Daily · Studio · Tape')return
  const {joints,weights}=mesh
  for(const name of [...front,boxPleat]){
    const back=name===boxPleat
    const target=new Correction(name,rest.length)
    for(let i=0,k=0;i<rest.length;i+=3,k+=4){
      const y=rest[i+1],z=rest[i+2]
      if(y>=1.033||(back?z>=-.003:z<=.09))continue
      // The overlapping centre seam crosses x=0, so use the garment's
      // painted leg attachment to identify the moving half.
      let s=0
      for(let j=k;j<k+4&&!s;j++)if(weights[j]>0)s=sides[joints[j]]
      if(!s||!back&&name!==front[s>0?0:1])continue
      const x=s*rest[i]
      const ax=back?.223:.155,bx=back?.120:.052
      const az=back?-.003:.09,bz=back?-.096:.147
      const u=smooth(ax,bx,x),v=smooth(1.033,.850,y),l=smooth(az,bz,z)
      const w=u*v*l
      if(w===0)continue
      const wing=smooth(.006,.081,x)
      const yoke=back?smooth(.87,.943,y):0
      const dx=s*(back?-.019+.041*wing:.046),dy=back?.064+.033*wing:.034,dz=back?-.058+.114*wing-.112*yoke:.014
      target.move(i,rest,dx*w,dy*w,dz*w)
      // Inverse-transpose normal transport preserves the original folds and
      // hard edge splits on the binding as the pleat closes.
      const a=back?w*slope(.006,.081,x):0
      const foreshorten=1/(1+a*.041)
      const roll=back?w*.112*slope(.87,.943,y):0
      const ty=n[i+1]+roll*n[i+2]
      const tx=(n[i]-a*s*(.033*ty+.114*n[i+2]))*foreshorten
      const gz=u*v*slope(az,bz,z),gy=u*slope(1.033,.850,y)*l+roll*gz
      const gx=(s*slope(ax,bx,x)*v*l-a*s*(.033*gy+.114*gz))*foreshorten
      const d=(dx*tx+dy*ty+dz*n[i+2])/Math.max(.055,1+gx*dx+gy*dy+gz*dz)
      const nx=tx-gx*d,ny=ty-gy*d,nz=n[i+2]-gz*d
      target.orient(i,n,nx,ny,nz)
    }
    out.push(target)
  }
}

function panel(back:boolean,sign:number){
  const probes:number[]=[]
  for(const x of back?[0,.035,.073,.115,.152,.171]:[.014,.054,.095]){
    for(const y of [.769,.838]){
      const z=back?-.121+.013*(y-.769)/.069+.038*(x/.171)**2:.171-.012*(x/.1)**2
      probes.push(x*sign,y,z,back?.87*smooth(.101,.019,x):0)
    }
  }
  return probes
}

type Basis = Matrix['m']

// Evaluate a sparse pair of hem rows in the posed hip frame against the
// tapered opposing thigh. All samples and skinned bases are reused.
function pressure(probes:number[],back:boolean,sign:number,own:Basis,other:Basis,hip:Basis,risk:number) {
  const x=-.108*sign,z=.053,y=.795
  const ax=other[0]*x+other[4]*y+other[8]*z+other[12]
  const ay=other[1]*x+other[5]*y+other[9]*z+other[13]
  const az=other[2]*x+other[6]*y+other[10]*z+other[14]
  const dx=other[0]*(-.018*sign)-other[4]*.199+other[8]*.002
  const dy=other[1]*(-.018*sign)-other[5]*.199+other[9]*.002
  const dz=other[2]*(-.018*sign)-other[6]*.199+other[10]*.002
  const inv=1/(dx*dx+dy*dy+dz*dz)
  let nearest=.14
  for(let i=0;i<probes.length;i+=4){
    const x=probes[i],y=probes[i+1],z=probes[i+2],w=probes[i+3]
    let px=own[0]*x+own[4]*y+own[8]*z+own[12]
    let py=own[1]*x+own[5]*y+own[9]*z+own[13]
    let pz=own[2]*x+own[6]*y+own[10]*z+own[14]
    if(w){
      px+=w*(hip[0]*x+hip[4]*y+hip[8]*z+hip[12]-px)
      py+=w*(hip[1]*x+hip[5]*y+hip[9]*z+hip[13]-py)
      pz+=w*(hip[2]*x+hip[6]*y+hip[10]*z+hip[14]-pz)
    }
    px-=ax;py-=ay;pz-=az
    const t=clamp((px*dx+py*dy+pz*dz)*inv)
    px-=dx*t;py-=dy*t;pz-=dz*t
    nearest=Math.min(nearest,Math.sqrt(px*px+py*py+pz*pz)+.016*t)
  }
  return back?smooth(.105,.079,nearest):smooth(.09,.06,nearest)*Math.max(risk,smooth(.071,.057,nearest))
}

function bend(sign:number,m:Basis,hip:Basis) {
  const inward=-sign*(hip[0]*m[8]+hip[1]*m[9]+hip[2]*m[10])
  const x=m[0]*sign*.141+m[4]*.517+m[8]*.05+m[12]-hip[12]
  const y=m[1]*sign*.141+m[5]*.517+m[9]*.05+m[13]-hip[13]
  const z=m[2]*sign*.141+m[6]*.517+m[10]*.05+m[14]-hip[14]
  const lateral=sign*(hip[0]*x+hip[1]*y+hip[2]*z)
  return Math.max(smooth(.130,.180,inward),smooth(.049,.012,lateral))
}

// Apply new contact pressure immediately. In free movement only, return
// to rest over at most 140 ms, with a vanishing final velocity. A paused
// tick holds the fold. The preview timeline always samples the pose alone.
function fold(weights:Map<string,number>,name:string,pressure:number,dt?:number){
  // Preserve the authored fall of the cloth at ordinary walking and
  // running clearance, including tiny IK variations on a sampled stride.
  pressure*=smooth(.112,.25,pressure)
  const prior=weights.get(name)
  if(dt!==undefined&&prior!==undefined&&prior>pressure){
    if(!dt)return
    const remaining=Math.max(0,Math.sqrt(prior)-dt/.14)
    pressure=Math.max(pressure,remaining*remaining)
  }
  weights.set(name,pressure)
}

export function pleatMotion(actor:PoseRig){
  const pose=(name:string)=>{
    const node=actor.nodes.get(name)!
    const rest=node.inverseBind
    const live=Matrix.Identity()
    return ()=>{
      rest.multiplyToRef(node.computeWorldMatrix(),live)
      return live.m
    }
  }
  const hip=pose('pelvis'),left=pose('thigh_l'),right=pose('thigh_r')
  const lf=panel(false,1),rf=panel(false,-1),lb=panel(true,1),rb=panel(true,-1)
  return (weights:Map<string,number>,dt?:number)=>{
    const h=hip(),l=left(),r=right()
    const risk=Math.max(bend(1,l,h),bend(-1,r,h))
    fold(weights,front[0],pressure(lf,false,1,l,r,h,risk),dt)
    fold(weights,front[1],pressure(rf,false,-1,r,l,h,risk),dt)
    fold(weights,boxPleat,Math.max(pressure(lb,true,1,l,r,h,risk),pressure(rb,true,-1,r,l,h,risk)),dt)
  }
}
