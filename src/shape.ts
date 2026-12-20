import { smooth, slope } from './movement'

export const shapeFields = ['shoulders','chest','waist','hips','legs'] as const
export type Region = typeof shapeFields[number]
export type Shape = Record<Region, number>
export const neutralShape = ():Shape => ({shoulders:0,chest:0,waist:0,hips:0,legs:0})

export interface ShapeBuffers {
  reference: Float32Array
  posed: Float32Array
  normal: Float32Array
  adjusted: Float32Array
}

// An edit to just one region can leave the other fitted normals intact.
// Returning to or from the rest shape, and multi-edits, refit all regions.
export function shapeEdit(last:Shape|undefined,next:Shape) {
  const changed=last?shapeFields.filter(k=>last[k]!==next[k]):shapeFields
  if(!changed.length)return
  const neutral=shapeFields.every(key=>next[key]===0)
  const field=changed.length===1&&last&&!neutral&&shapeFields.some(k=>last[k]!==0)?
    changed[0]:undefined
  return {neutral,field}
}

// Each region shares its derivatives between its position offset and the
// inverse-transpose normal correction. No per-vertex objects or triangle
// normal recomputation across UV seams, jewellery, cuffs or the neck.
class Zone {
  value=0
  dx=0
  dy=0
  constructor(private x0:number,private x1:number,private y0:number,private y1:number,
              private y2:number,private y3:number){}
  affects(a:number,y:number) {
    return y>this.y0&&y<this.y2&&(this.x0<this.x1?a>this.x0:a<this.x0)
  }
  sample(s:number,x:number,y:number){
    if(!s||y<=this.y0||y>=this.y2){
      this.value=this.dx=this.dy=0
      return
    }
    const a=Math.abs(x)
    const w=smooth(this.x0,this.x1,a)
    const bottom=smooth(this.y0,this.y1,y)
    const top=smooth(this.y2,this.y3,y)
    this.value=s*w*bottom*top
    this.dx=s*Math.sign(x)*slope(this.x0,this.x1,a)*bottom*top
    this.dy=s*w*(slope(this.y0,this.y1,y)*top+bottom*slope(this.y2,this.y3,y))
  }
}
const waist=new Zone(.265,.156,1.035,1.155,1.302,1.186)
const bust=new Zone(.265,.156,1.187,1.285,1.439,1.332)
const hip=new Zone(.255,.199,.751,.946,1.144,1.046)
const shoulder=new Zone(.078,.19,1.258,1.386,1.489,1.422)
const leg=new Zone(.232,.185,.109,.316,.989,.817)
const regions={shoulders:shoulder,chest:bust,waist,hips:hip,legs:leg}

// Work in bind space only on a slider edit or outfit swap. All
// outfits share this field so the skin and its stitched panels stay aligned.
export function deformShape(item:ShapeBuffers,s:Shape,field?:Region) {
  const {reference:ref,posed:p,normal:n,adjusted:out}=item
  const zone=field&&regions[field]
  let touched=false
  for(let i=0;i<ref.length;i+=3) {
    const x=ref[i],y=ref[i+1],z=ref[i+2],a=Math.abs(x)
    if(zone&&!zone.affects(a,y))continue
    touched=true
    waist.sample(s.waist,x,y)
    bust.sample(s.chest,x,y)
    hip.sample(s.hips,x,y)
    shoulder.sample(s.shoulders,x,y)
    leg.sample(s.legs,x,y)
    const span=.169-.070*smooth(.06,1.,y)
    const side=Math.sign(x)*smooth(.011,.099,a)
    const center=span*side
    const swell=smooth(.02,.12,z)
    const width=1.+.06*shoulder.value+.131*waist.value+.084*hip.value+.033*bust.value
    const depth=.109*waist.value+.10*hip.value
    p[i]=x*width+(x-center)*.106*leg.value
    p[i+1]=y
    p[i+2]=z+(z-.04)*depth+(z-.066)*.153*bust.value*swell+(z-.026)*.098*leg.value

    const xx=width+x*(.06*shoulder.dx+.131*waist.dx+.084*hip.dx+.033*bust.dx)
      +.106*((1.-span*slope(.011,.099,a))*leg.value+(x-center)*leg.dx)
    const xy=x*(.06*shoulder.dy+.131*waist.dy+.084*hip.dy+.033*bust.dy)
      +.106*(.070*slope(.06,1.,y)*side*leg.value+(x-center)*leg.dy)
    const zx=(z-.04)*(.109*waist.dx+.10*hip.dx)+(z-.066)*.153*bust.dx*swell+(z-.026)*.098*leg.dx
    const zy=(z-.04)*(.109*waist.dy+.10*hip.dy)+(z-.066)*.153*bust.dy*swell+(z-.026)*.098*leg.dy
    const zz=1+depth+.153*bust.value*(swell+(z-.066)*slope(.02,.12,z))+.098*leg.value
    const nz=n[i+2]/zz
    const nx=(n[i]-zx*nz)/xx
    const ny=n[i+1]-xy*nx-zy*nz
    const inv=1/Math.sqrt(Math.max(1e-15,nx*nx+ny*ny+nz*nz))
    out[i]=nx*inv;out[i+1]=ny*inv;out[i+2]=nz*inv
  }
  return touched
}
