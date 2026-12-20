import type { Material } from 'three'
import { Drawing, arc, mul, tau, unit, type Tone, type V } from './geometry'
import { archive, portal } from './archive'
import type { Finishes } from './finishes'

const pi = Math.PI

// A recessed wall panel with denser control points at its coves. The warm falloff
// and corner occlusion are vertex lighting, independent of the character's lights.
function panel(d: Drawing, mat: Material, x: number, y: number, z: number, w: number, h: number,
               tone = 1, lateral = false) {
  d.sheet(mat,9,13,(s,t)=>{
    const u = .5-.5*Math.cos(s*pi), v = .5-.5*Math.cos(t*pi)
    const side = Math.min(u,1-u)*w, end = Math.min(v,1-v)*h
    const occlusion = (1-.43*Math.exp(-Math.min(side,end)/.06))*tone
    const cast = .65*Math.exp(-(lateral ? side : end)/.36)
    const f = occlusion*(.83+.24*v)
    return [[x+(u-.5)*w,y+(v-.5)*h,z],[0,0,-1],[f+cast,f+.46*cast,f+.12*cast],
            x+u*w,v*h]
  },true)
}

// The relief has thin ridges sitting at different
// depths and catch the light from the alcove, with a gilt sun inset behind.
function relief(d:Drawing,m:Finishes,x:number) {
  const cx=x+1.48, cy=3.333
  d.sheet(m.bronze,49,7,(u,v)=>{
    const a=u*tau, r=.531*v
    const normal=unit([Math.cos(a)*v*.86,Math.sin(a)*v*.86,-1])
    return [[cx+r*Math.cos(a),cy+r*Math.sin(a),-.376-.025*(1-v*v)],normal,
        [1.07,.844,.551]]
  })
  d.tube(m.lamps,arc(52,t=>[cx+.557*Math.cos(t*tau),cy+.557*Math.sin(t*tau),-.388]),.008,.8,5)
  const crests:V[]=[[.55,.65,.666],[.169,.304,.324],[.072,.169,.198],[.049,.101,.126]]
  const hill=(x:number,w:number)=>Math.exp(-((x/w)**2))
  for (let i=0; i<4; i++) {
    const z=-.403-.0124*i
    const base=(s:number)=>1.768+.782*(2*s-1)**2
    const ridge=(s:number)=>{
      const a=(s-.5)*2
      const left=hill(a+.381-.063*i,.15+.021*i)
      const near=hill(a-.505+.023*i,.26-.028*i)
      const flicker=.078*Math.cos(a*14+i)+.023*Math.cos(a*29+2*i)+.02*Math.sin(a*38+1)
      const peak=i<2?.98*left+.42*near:.73*near+.2*left
      const t=Math.sin(pi*s)
      return Math.max(base(s)+.003,2.617+t*(peak-.238*i+flicker)+.058*Math.sin(a*6.28+i))
    }
    const span=6.091-.148*i
    d.sheet(m.pearl,65,4,(u,v)=>{
      const y=ridge(u), q=(1-v)*base(u)+v*y
      const n=unit([.051*Math.sin(14*u+i),.24*Math.cos(pi*v),-1])
      return [[x+span*(u-.5),q,z-.004*Math.sin(pi*v)],n,mul(crests[i],.61+.48*v)]
    },true)
    d.tube(m.bronze,arc(64,t=>[x+span*(t-.5),ridge(t),z-.002]),t=>.004+.0055*Math.sin(pi*t),1,4)
  }
}

export function vessel(d: Drawing, mat: Material, center: V, height: number, width: number, tone: Tone = 1) {
  const r = width*.5, h = height
  d.lathe(mat,center,[[.46*r,0],[.61*r,.035*h],[.93*r,.24*h],[r,.42*h],[.93*r,.58*h],
    [.57*r,.76*h],[.34*r,.81*h],[.3*r,.88*h],[.38*r,h],[.295*r,h],[.2*r,.95*h],[.06*r,.67*h]],tone)
}

function sides(draw: Drawing, m: Finishes, side: number) {
  const d = draw.wall([side*10,0,0],side*pi/2)
  d.box(m.ebony,[0,2.68,.1],[16.25,5.5,.2])
  d.box(m.steel,[0,.243,-.132],[16,.392,.26])
  d.box(m.lamps,[0,.131,-.287],[15.6,.042,.034])
  d.box(m.bronze,[0,.461,-.213],[15.83,.036,.158])
  for (let i=-4;i<4;i++) {
    const x = i*2+1
    d.box(m.alabaster,[x,2.829,-.122],[1.98,4.66,.22],.012)
    panel(d,m.alabaster,x,2.832,-.236,1.95,4.629,.92)
  }
  for (const j of [-1,1]) {
    const x = j*5.49
    d.box(m.steel,[x,2.7,-.245],[.56,5.4,.17],.045)
    d.box(m.ebony,[x,2.695,-.33],[.189,5.39,.051])
    d.box(m.lamps,[x,2.742,-.37],[.055,4.43,.04])
    d.box(m.bronze,[x+j*.24,2.73,-.332],[.024,5.27,.034])
  }
  if (side>0) {
    const x = 1.05, y = 2.803, w = 6.97, h = w/2.5
    d.box(m.wood,[x,y,-.281],[w+.23,h+.232,.079],.028,.69)
    d.box(m.bronze,[x,y,-.324],[w+.076,h+.076,.065],.014)
    d.sheet(m.landscape, 12, 9, (u,v)=>[
      [x+w*(u-.5), y+h*(v-.5), -.36],[0,0,-1],.8+.2*v,1-u,v,
    ],true)
    for(const q of [-1,1]) {
      d.box(m.lamps,[x,y+q*(h*.5+.14),-.265],[w-.46,.018,.038])
    }
  } else {
    const x = -.25
    d.box(m.ebony,[x,2.628,-.28],[6.77,4.18,.068])
    for(let i=-39;i<=39;i++) {
      d.box(m.wood,[x+i*.085,2.621,-.322],[.064,4.135,.098],0,.85+.13*Math.cos(i*17))
    }
    for (const q of [-1,1]) {
      d.box(m.lamps,[x,2.628+q*2.087,-.326],[6.764,.023,.05])
      d.box(m.bronze,[x+q*3.37,2.628,-.332],[.052,4.167,.097])
    }
    relief(d,m,x)
  }
}

function windowWall(d: Drawing, m: Finishes) {
  d.box(m.ebony,[0,.067,-7.964],[20.05,.138,.263])
  d.box(m.steel,[0,.158,-7.967],[20.05,.052,.292],.013)
  d.box(m.bronze,[0,.113,-7.817],[20.03,.023,.029])
  d.box(m.line,[0,.046,-7.821],[19.86,.016,.018])
  d.box(m.steel,[0,5.213,-7.942],[20.05,.469,.387],.032)
  d.box(m.line,[0,4.956,-7.836],[20.01,.027,.04])
  for (const s of [-1,1]) {
    for(const gap of [3.69,8.27]) {
      const x = s*gap
      d.box(m.ebony,[x,2.64,-8.048],[.163,5.38,.281],.03)
      d.box(m.steel,[x,2.676,-7.912],[.096,5.34,.087],.018)
      d.box(m.bronze,[x,2.68,-7.862],[.024,5.36,.023])
      for(const q of [-1,1]) {
        const fillet = (height: number, radius: number, direction: number) =>
          arc(14,u=>[x+q*(.069+radius*(1-Math.cos(u*pi/2))),height+direction*radius*Math.sin(u*pi/2),-7.986])
        d.tube(m.steel,fillet(4.139,.862,1),.048)
        d.tube(m.steel,fillet(.552,.41,-1),.035)
      }
    }
    d.box(m.ebony,[s*9.879,2.648,-7.938],[.377,5.38,.366])
    d.box(m.bronze,[s*9.674,2.68,-7.796],[.061,5.36,.061])
  }
}

function ceiling(d: Drawing, m: Finishes) {
  d.box(m.ebony,[0,5.487,0],[20.35,.2,16.31])
  d.box(m.alabaster,[0,5.311,0],[18.24,.17,14.26],.06,.93)
  d.box(m.steel,[0,5.253,0],[15.85,.146,11.76],.055)
  d.box(m.pearl,[0,5.188,0],[15.62,.125,11.54],.036)
  for(const q of [-1,1]) {
    d.box(m.steel,[q*9.651,5.155,0],[.738,.49,16.04],.062)
    d.box(m.lamps,[q*9.247,5.128,0],[.091,.088,15.76],.017)
    d.box(m.lamps,[q*8.996,5.22,0],[.098,.041,14.057],.012)
    d.box(m.lamps,[0,5.22,q*6.964],[18.04,.041,.098],.012)
    d.box(m.bronze,[q*7.782,5.093,0],[.048,.042,11.45])
    d.box(m.wood,[q*7.102,5.088,0],[.843,.121,11.37],.025)
    for(const x of [-1,1]) {
      d.box(m.lamps,[q*7.102+x*.343,5.011,0],[.068,.044,11.12],.012)
    }
  }
  // The orbital canopy echoes the brass meridians of the orrery.
  const ring = (r: number, y: number) => arc(84,t=>[Math.cos(t*tau)*r,y,Math.sin(t*tau)*r])
  d.tube(m.bronze,ring(3.23,5.109),.044)
  d.tube(m.lamps,ring(3.12,5.089),.037)
  d.tube(m.ebony,ring(2.771,4.834),.09,1,9)
  d.tube(m.bronze,ring(2.855,4.837),.039)
  d.tube(m.lamps,ring(2.771,4.758),.044)
  d.tube(m.bronze,ring(2.11,4.685),.066,1,9)
  d.tube(m.line,ring(2.11,4.628),.027)
  for(let i=0;i<6;i++) {
    const x = Math.cos(i*pi/3), z = Math.sin(i*pi/3)
    d.tube(m.steel,[[x*2.77,5.163,z*2.77],[x*2.77,4.855,z*2.77]],.016)
    d.tube(m.bronze,[[x*2.77,4.853,z*2.77],[x*2.11,4.693,z*2.11]],.014)
  }
}

export function interior(d: Drawing, m: Finishes) {
  d.box(m.ebony,[0,2.699,8.122],[20.1,5.411,.259])
  windowWall(d,m)
  portal(d,m)
  for(const sign of [-1,1]) {
    sides(d,m,sign)
    archive(d,m,sign)
    d.box(m.steel,[sign*9.054,2.691,7.835],[1.73,5.383,.34])
    panel(d,m.alabaster,sign*8.98,2.64,7.64,1.46,4.98,1.05,true)
    d.box(m.lamps,[sign*8.361,2.683,7.61],[.028,4.367,.025])
  }
  ceiling(d,m)
}
