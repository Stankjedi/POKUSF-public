import { Quaternion } from '@babylonjs/core/Maths/math.vector'
import { Correction, type FitMesh } from './three/figure/response'
import type { PoseRig } from './three/motion/rig'
import type { SupportMotion } from './support'
import { smooth, slope } from './movement'

// The cropped tank stops before the princess seams. The poplin's darts
// travel with the shirt, leaving the central placket completely pinned.
const cotton={hem:1.204,line:1.219,bias:.31,width:.0168,height:.0036}
const poplin={hem:1.153,line:1.234,bias:-.53,width:.027,height:.0044}
const panels:Record<string,typeof cotton>={
  'Street · Cotton':cotton,
  'Mist · Jersey':{hem:1.146,line:1.217,bias:-.61,width:.019,height:.0035},
  'Daily · Studio · Knit':{hem:1.162,line:1.234,bias:-.44,width:.025,height:.0041},
  'Office · Blouse':poplin,
  'Office · Thread':poplin,
}
const names=['Drape.L','Drape.R']

// Compact smooth ridges lift out of the existing ease. Pin the hem, side
// seams and trim. The opposite bias is loaded on the back of the garment.
export function drapeTargets(mesh:FitMesh,p:Float32Array,n:Float32Array,out:Correction[]){
  const cut=panels[mesh.name]
  if(!cut)return
  const {hem,line,bias,width,height}=cut
  for(let k=0;k<2;k++){
    const target=new Correction(names[k],p.length)
    for(let i=0;i<p.length;i+=3){
      const x=p[i],y=p[i+1],z=p[i+2],a=Math.abs(x)
      if(y<=hem||y>=1.277||a>=.121)continue
      const front=z>.041,face=front?1:-1
      const side=k?-face:face,u=x*side
      const w=front?width:width*1.14
      const rise=front?bias:.29
      const center=(front?line:hem+.029)+rise*u
      const t=(y-center)/w,r=t-1.52
      const t2=Math.max(0,1-t*t),r2=Math.max(0,1-r*r)
      if(!t2&&!r2)continue
      const ridge=t2*t2*t2+.52*r2*r2*r2
      const dy=-6*(t*t2*t2+.52*r*r2*r2)/w
      const inner=front&&cut===poplin?.022:-.036
      const full=front&&cut===poplin?.049:.039
      const outer=front&&cut===cotton?.068:.121
      const peak=outer-(front&&cut===cotton?.018:.04)
      const left=smooth(inner,full,u),right=smooth(outer,peak,u)
      const low=smooth(hem,hem+.022,y),high=smooth(1.277,1.248,y)
      const depth=front?.11:-.015
      const f=smooth(.041,depth,z)
      // Protect the winged badge on the tank even at the widest waist.
      const badge=front&&cut===cotton
      const pin=badge?smooth(.034,.051,a):1
      const top=badge?smooth(1.238,1.222,y):1
      const keep=pin+(1-pin)*top
      const area=left*right,span=low*high
      const weight=area*span*keep*f
      if(!weight)continue
      const dx=side*(slope(inner,full,u)*right+left*slope(outer,peak,u))
      const sy=slope(hem,hem+.022,y)*high+low*slope(1.277,1.248,y)
      const ax=badge?Math.sign(x)*slope(.034,.051,a)*(1-top):0
      const ay=badge?(1-pin)*slope(1.238,1.222,y):0
      const amp=face*height
      target.move(i,p,0,0,amp*weight*ridge)
      // Inverse transpose of z'=z+offset preserves the split normals.
      const gx=amp*(ridge*(dx*keep+area*ax)*span*f-weight*side*rise*dy)
      const gy=amp*(ridge*(sy*keep+span*ay)*area*f+weight*dy)
      const gz=amp*ridge*area*span*keep*slope(.041,depth,z)
      const nz=n[i+2]/(1+gz),nx=n[i]-gx*nz,ny=n[i+1]-gy*nz
      target.orient(i,n,nx,ny,nz)
    }
    out.push(target)
  }
}

function gather(x:number){
  return x<=0?0:x*x/(.38+x*x)
}

export function drapeMotion(actor:PoseRig){
  const bind=(name:string)=>actor.nodes.get(name)!.inverseBind
  const hip=Quaternion.FromRotationMatrix(bind('pelvis').clone().invert()).normalize()
  const chest=Quaternion.FromRotationMatrix(bind('spine_03')).normalize()
  const spine=['spine_01','spine_02','spine_03'].map(s=>actor.nodes.get(s)!.rotationQuaternion)
  const q=Quaternion.Identity()
  return (weights:Map<string,number>,lag:SupportMotion['offset'],gain:number,inhale:number)=>{
    // Chest relative to pelvis. The live pose supplies the diagonal load,
    // while the existing 120 Hz rib response supplies its release on turns
    // and footfalls, including paused samples and timeline seeks.
    hip.multiplyToRef(spine[0],q)
    q.multiplyInPlace(spine[1]).multiplyInPlace(spine[2]).multiplyInPlace(chest)
    const twist=2*(q.x*q.z-q.w*q.y)
    const roll=2*(q.x*q.y+q.w*q.z)
    const lean=2*(q.y*q.z+q.w*q.x)
    const shear=1.86*twist-2.1*roll+55*lag.twist-32*lag.x
    const load=1.84*lean+.32*inhale-45*lag.y
    weights.set(names[0],gain*gather(load+shear))
    weights.set(names[1],gain*gather(load-shear))
  }
}
