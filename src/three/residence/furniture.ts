import { Drawing, add, arc, mul, seed, tau, unit, type V } from './geometry'
import type { Finishes } from './finishes'
import { footprint } from './layout'
import { vessel } from './interior'

const pi = Math.PI
const sea: V = [.046,.134,.163]
const ink: V = [.036,.064,.112]
const champagne: V = [.92,.658,.407]

function plant(d: Drawing, m: Finishes, root: V, height: number, seedNumber: number, tiered: boolean) {
  const next = seed(seedNumber)
  const bark: V = [.43,.369,.28]
  const trunk = (f: number): V => add(root, mul([.07*Math.sin(f*4.2),f,.03*Math.sin(f*9)],height))
  d.tube(m.wood,arc(13,t=>trunk(.96*t)),t=>height*(.021-.017*t),bark,8)

  function leaf(origin: V, angle: number, size: number, rise: number, shade: V) {
    const sin = Math.sin(angle), cos = Math.cos(angle)
    const spine: V = [cos,0,sin], cross: V = [sin,0,-cos]
    const width = .18+next()*.157
    const curl = .32+next()*.44
    d.sheet(m.leaves,3,size<.162?4:5,(u,v)=>{
      const edge = 2*u-1
      const fold = width*(.035+.965*Math.sin(Math.pow(v,.86)*pi))
      const vertical = rise*v + curl*v*(1-v) - Math.abs(edge)*fold*.36
      const p = add(add(mul(spine,v),mul(cross,fold*edge)),[0,vertical,0])
      const n = unit(add(add([0,1,0],mul(spine,-rise-curl*(1-2*v))),mul(cross,edge*.46)))
      return [add(origin,mul(p,size)),n,mul(shade,(.58+.56*v)*(1-.21*Math.abs(edge)))]
    },true)
  }
  const limbs = tiered ? 23 : 15
  for(let i=0;i<limbs;i++) {
    const a = i*2.4+next()*.35
    const h = .18+.63*(i/limbs)
    const spread = (.205+.137*next())*(1-.48*h)
    const dx = Math.cos(a)*spread, dz = Math.sin(a)*spread
    const crown = (.12+.15*next())*(1-.31*h)
    const fork = (t: number): V => add(trunk(h),mul([dx*t,crown*(1.47*t-.47*t*t),dz*t],height))
    d.tube(m.wood,arc(5,fork),t=>height*(.008-.0066*t),bark,5)
    for(let j=0;j<(tiered?4:3);j++) {
      const ax = a+(j%2===0?1:-1)*(.47+.67*next())
      const base = fork(.28+.211*j)
      const run = .083+.083*next(), lift = .071+next()*.053
      const twig = (t: number): V => add(base,mul([Math.cos(ax)*run*t,lift*(t+.13*Math.sin(pi*t)),Math.sin(ax)*run*t],height))
      d.tube(m.wood,arc(3,twig),t=>height*(.0032-.0025*t),bark,4)
      for(let k=0;k<7;k++) {
        const theta = ax+(k%2?1:-1)*(.39+next()*1.09)
        const tone = (.54+next()*.69)*(.65+.54*h)
        const shade: V = tiered ? [tone*(.63+next()),tone*(.78+next()*.62),tone*.58] :
          [tone*.58,tone*1.16,tone*(1.08+next()*.4)]
        leaf(twig(.12+k*.145),theta,height*((tiered ? .076 : .11)+next()*.082),-.21+next()*.93-(k%2)*.13,shade)
      }
    }
  }
  for(let i=0; i<42; i++) {
    const angle = next()*tau, reach = next()*.13
    const p = add(root,mul([reach*Math.cos(angle),0,reach*Math.sin(angle)],height))
    leaf(p,angle,height*(.089+next()*.071),.5+next()*.88,[.71,.95,.65])
  }
}

function planter(d: Drawing, m: Finishes, x: number, z: number, h: number, seedNumber: number, tiered = true) {
  d.lathe(m.ebony,[x,0,z],[[.51,0],[.56,.016],[.56,.12],[.54,.16],[.001,.161]])
  d.lathe(m.bronze,[x,0,z],[[.56,.081],[.579,.11],[.575,.14],[.521,.15]])
  d.lathe(m.pearl,[x,0,z],[[.43,.136],[.525,.164],[.595,.25],[.645,.409],[.69,.74],[.69,.767],
    [.67,.8],[.59,.791],[.58,.71],[.58,.48]],1,52)
  d.lathe(m.bronze,[x,0,z],[[.686,.708],[.701,.73],[.703,.754],[.69,.773]],1,52)
  d.lathe(m.ebony,[x,.738,z],[[.625,0],[.6,.011],[.3,.024],[.001,.019]],.38)
  // Budget for the terminal branches and leaf tips above the trunk.
  plant(d,m,[x,.75,z],(h-.75)*.85,seedNumber,tiered)
}

function cushion(d: Drawing, m: Finishes, center: V, size: V, tint: V, pitch=0, roll=0) {
  const radii = mul(size,.5), round = .35
  const power = (x: number,k: number) => Math.sign(x)*Math.pow(Math.abs(x),k)
  const rot = ([x,y,z]: V): V => {
    const a = x*Math.cos(roll)-y*Math.sin(roll), b = y*Math.cos(roll)+x*Math.sin(roll)
    return [a,b*Math.cos(pitch)-z*Math.sin(pitch),b*Math.sin(pitch)+z*Math.cos(pitch)]
  }
  const rounded = (u: number, v: number, exp: number): V => [
    power(Math.cos(u),exp)*power(Math.cos(v),exp),
    power(Math.sin(v),exp),
    power(Math.sin(u),exp)*power(Math.cos(v),exp),
  ]
  const shape = (u: number,v: number) => {
    const [x,y,z] = rounded(u,v,round)
    return add(center,rot([radii[0]*x,radii[1]*y,radii[2]*z]))
  }
  d.sheet(m.fabric,25,13,(s,t)=>{
    const u=s*tau,v=(t-.5)*pi
    const [nx,ny,nz] = rounded(u,v,2-round)
    const normal=rot(unit([nx/radii[0],ny/radii[1],nz/radii[2]]))
    const point = shape(u,v)
    return [point,normal,mul(tint,.86+.12*Math.sin(v)),point[0]+point[2]*.34,point[1]+point[2]*.85]
  },true)
  d.tube(m.fabric,arc(40,t=>shape(t*tau,-.11)),.0042,mul(tint,.74),5)
}

function lounge(draw: Drawing, m: Finishes) {
  const {sofa,table,side} = footprint
  const sofaD = draw.wall([sofa.x,0,sofa.z],-pi/2)
  sofaD.box(m.ebony,[0,.114,0],[4.21,.208,1.142],.086)
  sofaD.box(m.bronze,[0,.182,0],[4.503,.032,1.273],.012)
  sofaD.box(m.wood,[0,.243,0],[4.602,.11,1.4],.05,.62)
  const cloth: V = [.856,.803,.72]
  for (let i=-1;i<=1;i++) {
    cushion(sofaD,m,[i*1.366,.407,-.133],[1.372,.252,1.19],cloth)
    cushion(sofaD,m,[i*1.365,.66,.434],[1.387,.809,.433],mul(cloth,.92),.16)
  }
  for (const q of [-1,1]) {
    cushion(sofaD,m,[q*2.199,.494,-.056],[.324,.539,1.312],mul(cloth,.895))
    cushion(sofaD,m,[q*1.753,.817,.066],[.583,.62,.22],q<0 ? sea : ink,.29,q*.28)
    cushion(sofaD,m,[q*1.316,.72,.036],[.57,.414,.224],q<0 ? champagne : sea,.33,-q*.16)
  }
  const t = draw.wall([table.x,0,table.z],-pi/2)
  t.box(m.ebony,[0,.086,0],[1.658,.171,.844],.071)
  t.box(m.wood,[0,.218,0],[1.81,.277,.976],.112,.718)
  t.box(m.bronze,[0,.336,0],[2.032,.035,1.19],.016)
  t.box(m.pearl,[0,.387,0],[2.101,.074,1.221],.035)
  for(let i=0;i<3;i++) {
    t.box(m.fabric,[.52,.448+i*.051,.07],[.486,.052,.327],.007,i===0?sea:champagne,.14*i)
    t.box(m.pearl,[.52,.448+i*.051,.07],[.471,.034,.333],.003,.8,.14*i)
  }
  t.lathe(m.wood,[-.43,.425,-.061],[[.001,0],[.302,0],[.313,.041],[.29,.041],[.285,.018],[.001,.018]])
  t.lathe(m.clay,[-.42,.446,-.07],[[.068,0],[.079,.011],[.099,.152],[.094,.16],[.088,.157],[.071,.066]])
  t.lathe(m.wood,[-.42,.582,-.07],[[.087,0],[.08,.002],[.001,.002]],.27)
  t.tube(m.clay,arc(16,t=>[-.341+.08*Math.sin(t*pi),.525+.056*Math.cos(t*pi),-.07]),.012)
  const lamp = draw.wall([side.x,0,side.z],0)
  lamp.lathe(m.wood,[0,0,0],[[.35,0],[.39,.051],[.364,.117],[.146,.32],[.182,.48],[.393,.55],[.398,.575],[.001,.575]])
  lamp.lathe(m.bronze,[0,0,0],[[.391,.561],[.41,.571],[.413,.603],[.399,.619],[.018,.619]])
  lamp.lathe(m.ebony,[0,.619,0],[[.116,0],[.133,.015],[.123,.041],[.026,.07],[.021,.226],[.005,.239]])
  lamp.sheet(m.lamps,33,9,(u,v)=>{
    const a=u*tau, b=v*pi*.5, r=.295*Math.cos(b)
    const tone=1.06-.51*v+.082*Math.cos(a*8)
    return [[Math.cos(a)*r,.799+.185*Math.sin(b),Math.sin(a)*r],
      unit([Math.cos(a)*Math.cos(b),Math.sin(b)*1.49,Math.sin(a)*Math.cos(b)]),[tone,.943*tone,.768*tone]]
  },true)
  lamp.lathe(m.lamps,[0,.791,0],[[.001,0],[.287,0]],1,22)
  lamp.lathe(m.bronze,[0,.791,0],[[.294,-.012],[.301,.001],[.299,.019],[.286,.024]])
}

function consoleTable(draw: Drawing, m: Finishes) {
  const seat = footprint.windowSeat
  const d = draw.wall([seat.x,0,seat.z],pi/2)
  d.box(m.ebony,[0,.276,.129],[6.35,.362,.81],.093)
  d.box(m.lamps,[0,.14,-.314],[6.181,.021,.04])
  d.box(m.wood,[0,.535,0],[6.84,.456,1.057],.04,.63)
  for(let i=-3; i<=3;i++) d.box(m.wood,[i*.964,.538,-.551],[.947,.414,.103],.021,.78+.15*Math.cos(i*8))
  d.box(m.bronze,[0,.76,0],[6.879,.031,1.22])
  d.box(m.alabaster,[0,.823,0],[6.909,.097,1.245],.033)
  vessel(d,m.steel,[-2.869,.8715,.064],.781,.403)
  vessel(d,m.bronze,[-2.53,.8715,-.073],.33,.255)
  d.box(m.ebony,[2.227,.933,.021],[1.432,.113,.658],.047)
  d.lathe(m.bronze,[2.236,.989,.021],[[.069,0],[.31,.056],[.34,.152],[.347,.169],[.32,.16],[.008,.056]],1,44)
  plant(d,m,[2.235,1.044,0],.659,1717,false)
  for(let i=0; i<5;i++) {
    d.box(m.fabric,[-1.5, .893+i*.051, .122],[.65,.049,.396],.007,i%2 ? champagne : ink,.18*Math.sin(i*3.49))
  }
}

export function furniture(draw: Drawing, m: Finishes) {
  const {terraceLeft,terraceRight,rightTree} = footprint
  planter(draw,m,terraceLeft.x,terraceLeft.z,terraceLeft.height,315)
  planter(draw,m,terraceRight.x,terraceRight.z,terraceRight.height,414,false)
  planter(draw,m,rightTree.x,rightTree.z,rightTree.height,881)
  lounge(draw,m)
  consoleTable(draw,m)
}
