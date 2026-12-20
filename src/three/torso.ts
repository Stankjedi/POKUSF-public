import { Vector3 } from 'three'

// Bind-space millimetres, +Y up and +Z towards the camera. Each look uses
// the same field on both sides of its stitched edges, including UV splits.
function ease(a:number,b:number,x:number) {
  const t=(x-a)/(b-a)
  return t<=0?0:t>=1?1:t*t*(3-2*t)
}

function bell(x:number,r:number) {
  const q=x/r
  return Math.exp(-q*q)
}

// The knit stretches between the two high points. Set the take-up for
// each fabric in its original cut, before posing or applying body sliders.
type Cut = {
  span:number
  clavicle:number
  opening?:number
  compression?:boolean
  chain?:boolean
  placket?:boolean
  armlet?:number
}
function cut(name:string):Cut {
  const look=name.split(' · ',1)[0]
  switch(look){
    case 'Office':return {span:0,clavicle:.24,placket:true}
    case 'Mist':return {span:10,clavicle:.32}
    case 'Fit':case 'Studio':return {span:25.6,clavicle:.44,compression:true}
    case 'Daily':case 'Afterhours':return {span:15.5,clavicle:1,opening:1352}
    case 'Tide':return {span:23.8,clavicle:1,opening:1330,compression:true}
    case 'Cotton':return {span:24.2,clavicle:1,opening:1343,compression:true}
    case 'Nocturne':case 'Atria':return {span:0,clavicle:1,opening:1300,armlet:7.7}
    default:return {span:12.8,clavicle:1,opening:1320,chain:true}
  }
}

function shape(x:number,y:number,z:number,cutaway:Cut,out:Vector3) {
  const {opening,clavicle:bone,span,compression,armlet}=cutaway
  const r=Math.abs(x)
  const front=ease(43,126,z)*ease(148,113,r)
  const bowl=front*ease(1244,1294,y)*ease(1401,1331,y)
  // Carry the cups up over the rib cage. Let the middle of the placket
  // stay quiet and let a continuous sheet of cloth span the sternum.
  const medial=ease(4,48,r)
  const bridge=(.15+.58*ease(1370,1325,y))*ease(1254,1292,y)
  let lift=10.6*bowl*(cutaway.placket?ease(9,47,r):bridge+(1-bridge)*medial)
  // A shallow supported arc eases into the side panels with zero slope.
  // Translation through depth keeps piping thickness and fabric texture.
  let depth=0
  if(span&&r<73&&y<1384&&z>68){
    const q=1-(r/73)**2
    const panel=q*q*q*ease(68,122,z)
    const low=compression?ease(1244,1298,y):ease(1260,1311,y)
    const high=cutaway.chain?ease(1352,1318,y):ease(1382,1312,y)
    depth=span*(panel*low*high)
    if(compression)lift+=panel*ease(1244,1295,y)*ease(1384,1336,y)*(2.6+4.8*bell(y-1337,23))
  }
  if(compression&&front&&y<1400){
    // Ease the upper edge into the chest and blend the lower roll back
    // into the ribs before it reaches the armhole or the fixed band.
    depth+=front*ease(1244,1260,y)*ease(1400,1370,y)*
      (ease(10,54,r)*ease(123,95,r)*(1.6*bell(y-1368,22)-2.6*bell(y-1334,26))-
       1.4*bell(r-96,24)*bell(y-1267,23))
  }
  // Taper the lateral roll into the armhole. Avoid pulling the axillary
  // hinge and arm inwards with the front of the garment.
  const side=ease(96,131,r)*ease(151,138,r)*ease(21,81,z)*ease(1263,1310,y)*ease(1370,1322,y)
  let inward=bowl*ease(0,66,r)*(2.5+1.35*ease(80,115,r))
  if(side)inward+=side*(2.4+1.25*bell(y-1321,14))
  // The raised leather and gilt returns on Nocturne sit just under the
  // arm. Share the clearance between the ribs and the inner armhole.
  if(armlet){
    const room=armlet*ease(-38,-8,z)*ease(127,76,z)*ease(1257,1300,y)*ease(1399,1351,y)
    inward+=room*(ease(82,118,r)*ease(153,134,r)-.89*ease(138,161,r)*ease(215,186,r))
  }
  // Let the cloth pass over the sternum. The shallow central contour
  // appears on exposed skin and fades before the pendant and throat.
  if(front){
    const upper=front*bell(y-1345,38)*ease(1244,1280,y)
    const arc=(.9*bell(r-46,28)-1.35*bell(r-85,31))*medial
    const groove=opening&&y>opening&&y<1380?
      (5.7*bell(x,38)-8.9*bell(x,18))*ease(opening,opening+19,y)*ease(1380,1350,y):0
    depth+=upper*(arc+groove)
  }

  // From the notch to the acromion the collarbone rises, then rounds
  // over. Pair the crest with the shallow hollow immediately above it.
  const shoulder=ease(14,54,z)*ease(151,109,r)*ease(1382,1410,y)*ease(1476,1452,y)
  if(!shoulder)return out.set(-Math.sign(x)*inward,lift,depth)
  const ridge=1424+14*ease(6,88,r)-5*ease(98,146,r)
  const h=y-ridge
  const clavicle=ease(5,27,r)*(3.5*bell(h,10)-3.25*bell(h-13,12.8)-.85*bell(h+15,13))
  const notch=2.25*bell(x,13)*bell(y-1428,14)
  return out.set(-Math.sign(x)*inward,lift,depth+bone*shoulder*(clavicle-notch))
}

// The chain shares its metal panel with clasps and strap hardware.
// Recognise each six-point section by its 1.06 mm radius and translate
// the whole section. This keeps its gauge even as it follows the ridge.
function chainRing(p:Float32Array,i:number,cutaway:Cut,d:Vector3) {
  if(i+18>p.length)return false
  let x=0,y=0,z=0
  for(let j=i;j<i+18;j+=3){
    x+=p[j];y+=p[j+1];z+=p[j+2]
  }
  x*=1000/6;y*=1000/6;z*=1000/6
  for(let j=i;j<i+18;j+=3){
    const a=p[j]*1000-x,b=p[j+1]*1000-y,c=p[j+2]*1000-z
    if(Math.abs(a*a+b*b+c*c-1.06*1.06)>.004)return false
  }
  shape(x,y,z,cutaway,d)
  for(let j=i;j<i+18;j+=3){
    p[j]+=d.x*.001
    p[j+1]+=d.y*.001
    p[j+2]+=d.z*.001
  }
  return true
}

/**
 * Apply once to the packed position and normal attributes of a fitted
 * Three.js geometry before building the slider and motion targets.
 */
export function fitTorso(position:Float32Array,normal:Float32Array,name:string):void {
  const cutaway=cut(name)
  const chain=name==='Street · Metal'||name==='Aster · Brushed silver'
  const pendant=chain||name==='Street · Crystal'||name==='Street · Smoke'||
    name==='Aster · Dewdrop'||name==='Aster · Titanium'
  const n=new Vector3(),u=new Vector3(),v=new Vector3()
  const d=new Vector3(),probe=new Vector3()
  const minZ=cutaway.armlet?-38:14,maxX=cutaway.armlet?215:151
  // Differentiate the displacement along the two tangents. Their cross
  // product carries the authored split normals through the local Jacobian.
  const step=.002
  function bend(t:Vector3,x:number,y:number,z:number) {
    shape(x+step*t.x,y+step*t.y,z+step*t.z,cutaway,probe)
    t.addScaledVector(probe.sub(d),1/step)
  }
  for(let i=0;i<position.length;i+=3){
    const x=position[i]*1000,y=position[i+1]*1000,z=position[i+2]*1000
    if(chain&&y>1351&&Math.abs(x)<81&&chainRing(position,i,cutaway,d)){
      i+=15
      continue
    }
    if(y<=1244||y>=1476||z<=minZ||Math.abs(x)>=maxX)continue
    if(pendant&&y>1360&&y<1387&&Math.abs(x)<11)continue
    shape(x,y,z,cutaway,d)
    if(d.lengthSq()<1e-18)continue
    n.fromArray(normal,i)
    if(Math.abs(n.z)>.7)u.set(n.z,0,-n.x)
    else u.set(-n.y,n.x,0)
    u.normalize()
    v.crossVectors(n,u)
    bend(u,x,y,z)
    bend(v,x,y,z)
    n.crossVectors(u,v).normalize().toArray(normal,i)
    position[i]+=d.x*.001
    position[i+1]+=d.y*.001
    position[i+2]+=d.z*.001
  }
}
