import type { Material } from 'three'
import { Drawing, add, arc, mul, seed, tau, unit, type Tone, type V } from './geometry'
import type { Finishes } from './finishes'

const pi = Math.PI
const brass: V = [.98,.78,.57]
const indigo: V = [.053,.087,.146]
const celadon: V = [.31,.56,.52]
const amber: V = [.86,.415,.162]

// The reveals continue up both jambs,
// turning through quarter circles into the horizontal section of the lintel.
function sweep(half: number, top: number, radius: number) {
  return [...arc(1,t=>[-half,t*(top-radius),0]), ...arc(16,t=>{
    const a=(1-t)*pi*.5
    return [-half+radius-radius*Math.sin(a),top-radius+radius*Math.cos(a),0]
  }).slice(1), ...arc(16,t=>{
    const a=t*pi*.5
    return [half-radius+radius*Math.sin(a),top-radius+radius*Math.cos(a),0]
  }),[half,0,0] as V]
}

function reveal(d: Drawing, mat: Material, half: number, top: number, r: number,
                profile: V[], tint: Tone = 1) {
  const curves = profile.map(([delta,z])=>sweep(half+delta,top+delta,r+delta)
    .map(([x,y]):V=>[x,y,z]))
  const count = curves[0].length
  d.sheet(mat,count,profile.length,(s,t)=>{
    const row=Math.round(t*(profile.length-1)), column=Math.round(s*(count-1))
    const p=curves[row][column]
    const a=curves[row][Math.max(0,column-1)], b=curves[row][Math.min(count-1,column+1)]
    const l=profile[Math.max(0,row-1)], h=profile[Math.min(profile.length-1,row+1)]
    const x=b[0]-a[0], y=b[1]-a[1], f=Math.hypot(x,y)
    const n=unit([y*(h[1]-l[1])/f,-x*(h[1]-l[1])/f,-(h[0]-l[0])])
    const value=profile[row][2]
    return [p,n,typeof tint==='number'?tint*value:mul(tint,value),p[0],p[1]]
  },true)
}

function circle(cx:number,cy:number,z:number,r:number,start=0,sweep=tau) {
  return arc(Math.ceil((r<.12?28:68)*sweep/tau),t=>[cx+r*Math.cos(start+t*sweep),cy+r*Math.sin(start+t*sweep),z])
}

export function portal(d: Drawing,m:Finishes) {
  const a=1.63,h=3.81,r=.55
  d.box(m.ebony,[0,2.71,7.975],[6.7,5.44,.11])
  for(const s of [-1,1]){
    const x=s*.873
    d.box(m.steel,[x,1.999,7.865],[1.726,4.007,.104],.018,[.56,.663,.769])
    // Curved title-free door leaves. Keeping the middle quiet isolates the head.
    d.sheet(m.steel,17,11,(u,v)=>{
      const p=u*1.68+.012, q=v*3.875
      const inset=Math.exp(-((p-1.48)**2)/.023)
      // Satin blue steel picks up a broad, cool reflection of the opposite
      // window. The midtones keep dark hair legible in the follow camera.
      const window=.59+.41*Math.exp(-((q-2.07)**2)/2.4)
      const contour=window*(.94+.24*v-.32*Math.exp(-q/.35)+.32*inset)
      return [[s*p,q,7.808-.023*Math.sin(u*pi)],unit([s*.046*Math.cos(u*pi),0,-1]),
              [contour*2.4,contour*2.98,contour*3.46],p,q]
    },s>0)
    d.box(m.ebony,[s*.012,1.957,7.806],[.023,3.916,.02])
    d.box(m.bronze,[s*.035,1.95,7.799],[.009,3.894,.016],0,.57)
    for(const p of [1.31,1.363]) {
      const z=7.779, y=3.204+p-1.31
      d.tube(p===1.31?m.bronze:m.ebony,
             [[s*p,.008,z],[s*p,y,z],...arc(12,t=>[s*(p-.35+.35*Math.cos(t*pi*.5)),y+.35*Math.sin(t*pi*.5),z]).slice(1),
              [s*.044,y+.35,z]],p===1.31?.008:.016,.73,6)
    }
    d.box(m.ebony,[s*1.491,1.64,7.763],[.108,3.227,.032],.015,.65)
    d.box(m.line,[s*1.492,1.768,7.746],[.009,2.659,.016],0,.76)
    d.box(m.bronze,[s*1.491,.367,7.735],[.088,.034,.041],.009)
    const corner = (v:number):V => [s*(1.08+.967*Math.cos(v*pi*.5)),3.26+.967*Math.sin(v*pi*.5),7.528]
    d.sheet(m.alabaster, 18, 3,(u,v)=>{
      const c = corner(u)
      return [[c[0],c[1]+(5.4-c[1])*v,7.529],[0,0,-1],.67+.32*v]
    },s<0)
    d.box(m.alabaster,[s*2.338,2.709,7.693],[.59,5.421,.337],.029,.86)
    d.box(m.ebony,[s*2.704,2.685,7.725],[.189,5.38,.287],.022)
    d.box(m.line,[s*2.698,2.7,7.568],[.022,4.705,.025],0,.73)
    d.box(m.bronze,[s*2.60,2.699,7.523],[.026,5.36,.029])
    for (let i=0; i<5; i++)d.box(m.wood,[s*(2.86+i*.078),2.69,7.691],[.054,5.39,.259],0,.58)
  }
  d.box(m.alabaster,[0,4.842,7.706],[2.167,1.255,.354],0,.83)
  // Five profiles share a centre of curvature, with separate physical depths.
  reveal(d,m.ebony,a,h,r,[[0,7.818,.1],[.033,7.765,.3],[.065,7.746,1],[.086,7.662,.46]])
  reveal(d,m.bronze,a,h,r,[[.072,7.696,.49],[.089,7.655,1],[.132,7.642,.9],[.147,7.661,.5]])
  reveal(d,m.lamps,a,h,r,[[.142,7.665,.55],[.16,7.639,1],[.18,7.651,.93]])
  reveal(d,m.steel,a,h,r,[[.172,7.685,.095],[.217,7.69,.36],[.23,7.659,.43],
          [.255,7.561,.93],[.296,7.511,1.3],[.312,7.507,1],[.329,7.508,.62]])
  reveal(d,m.bronze,a,h,r,[[.326,7.519,.48],[.331,7.502,1],[.34,7.5,1],[.352,7.512,.58]])
  reveal(d,m.alabaster,a,h,r,[[.35,7.532,.64],[.365,7.512,.74],[.415,7.509,.94],[.453,7.541,1]])
  // A restrained suite mark and a touchless lock at the left pilaster.
  const cx=2.312,z=7.503
  d.box(m.steel,[cx,1.794,7.496],[.29,1.016,.041],.02)
  d.box(m.ebony,[cx,1.793,7.469],[.267,.99,.021],.01)
  for(const x of [cx+.096,cx-.011]) {
    d.tube(m.porcelain,[[x,2.047,z-.06],[x-.081,2.047,z-.06],[x-.017,1.91,z-.06]],.0075)
    d.tube(m.bronze,[[x+.003,2.07,z-.055],[x-.082,2.07,z-.055]],.004)
  }
  d.tube(m.line,circle(cx,1.486,7.449,.066,.11,5.91),.004,1,5)
  d.tube(m.bronze,circle(cx,1.486,7.447,.049,-1.25,5.21),.006,1,5)
  for(let i=-2;i<=2;i++) d.box(m.line,[cx+i*.009,1.486,7.441],[.002,.042-.008*Math.abs(i),.002])
  d.box(m.porcelain,[cx,1.813,7.451],[.178,.004,.006])
}

function sphere(d:Drawing, mat:Material, center:V, radius:number, tint:Tone, sides=14) {
  const profile:Array<[number, number]>=[]
  const rings=radius<.08?7:10
  for(let j=0;j<=rings;j++){
    const a=pi*(j/rings-.5)
    profile.push([Math.max(.00008,Math.cos(a)*radius),Math.sin(a)*radius])
  }
  d.lathe(mat,center,profile,tint,sides)
}

function orrery(d:Drawing,m:Finishes,x:number,y:number,z:number) {
  d.lathe(m.ebony,[x,y,z],[[.36,0],[.372,.012],[.37,.038],[.347,.067],[.306,.095],[.002,.096]],1,48)
  d.lathe(m.bronze,[x,y,z],[[.366,.024],[.377,.035],[.377,.044],[.359,.045]],1,48)
  d.lathe(m.bronze,[x,y,z],[[.273,.081],[.28,.104],[.272,.123],[.159,.154],
       [.092,.191],[.066,.231],[.044,.314],[.032,.53],[.031,1.089],[.002,1.1]],brass)
  const center: V = [x,y+1.069,z]
  // Brass meridians are turned in 3D and share two gimbal bearings.
  for (const s of [-1,1]) {
    d.tube(m.bronze,arc(24,t=>[x+s*(.19+.53*Math.sin(t*pi*.5)),y+.119+.949*t,z]),
      t=>.026+.016*Math.exp(-t*17),brass)
    sphere(d,m.steel,add(center,[.723*s,0,0]),.073,1)
    sphere(d,m.bronze,add(center,[.727*s,0,-.051]),.046,1)
  }
  d.tube(m.bronze,circle(x,center[1],z,.699),.018,1,6)
  d.tube(m.ebony,circle(x,center[1],z,.68),.012,1,6)
  for(let j=0;j<48;j++) {
    const a=j/48*tau, f=j%4===0
    const radial=(r:number):V=>[x+r*Math.cos(a),center[1]+r*Math.sin(a),z-.011]
    d.tube(f?m.porcelain:m.bronze,[radial(.696),radial(f?.644:.673)],f?.0056:.004,1,4)
  }
  sphere(d,m.bronze,center,.181,[1.13,.84,.45],30)
  d.tube(m.lamps,circle(x,center[1],z,.186),.009,1,5)
  for(let i=0;i<3;i++) {
    const tilt=[-.56,.36,1.91][i]
    const u=[1.023,.829,.574][i], w=[.32,.479,.5][i]
    const forward=[.22,-.296,.26][i]
    const onOrbit=(a:number):V=>[x+u*Math.cos(a)*Math.cos(tilt)-w*Math.sin(a)*Math.sin(tilt),
      center[1]+w*Math.sin(a)*Math.cos(tilt)+u*Math.cos(a)*Math.sin(tilt),z+forward*Math.sin(a)]
    d.tube(i===1?m.porcelain:m.bronze,arc(68,t=>onOrbit(t*tau)),i===1?.0059:.011,1,6)
    for(let j=0;j<2;j++){
      const pos=onOrbit([2.93,-.37,5.31][i]+j*2.88)
      const r=[.083,.108,.058][i]*(j?.58:1)
      sphere(d,j?m.bronze:m.clay,pos,r,j?.88:[celadon,indigo,amber][i])
      if (!j && i===1) {
        d.tube(m.bronze,arc(24,t=>add(pos,[r*1.7*Math.cos(t*tau),r*.58*Math.cos(t*tau),r*.94*Math.sin(t*tau)])),.008)
      }
    }
  }
}

function bonsai(d:Drawing,m:Finishes,x:number,y:number,z:number) {
  const rand=seed(6574)
  const bark:V=[.218,.16,.114]
  const base:V=[x,y,z]
  d.lathe(m.ebony,base,[[.227,0],[.26,.009],[.26,.034],[.29,.045]])
  d.lathe(m.clay,base,[[.223,.024],[.273,.028],[.35,.089],[.396,.148],[.408,.189],
    [.409,.215],[.378,.222],[.37,.174],[.3,.112],[.001,.112]],celadon,40)
  d.lathe(m.bronze,base,[[.393,.141],[.411,.149],[.411,.161],[.397,.169]])
  d.lathe(m.ebony,base,[[.379,.185],[.325,.208],[.129,.24],[.001,.231]],.45)
  for(let i=0;i<25;i++) {
    const a=tau*rand(), reach=.133+.16*rand()
    const p=add(base,[Math.cos(a)*reach,.21-.051*reach,Math.sin(a)*reach])
    const r=.041+.051*rand()
    d.lathe(m.leaves,p,[[r,-.017],[r*.81,r*.39],[r*.27,r*.54],[0,r*.61]],
            mul([.51,.78,.34],.6+.61*rand()),7)
  }

  // Cloud-pruned pine. The canopy grows from the knuckles of a twisting trunk.
  const root=add(base,[-.048,.212,0])
  const trunk:V[]=[[0,-.038,0],[.021,.084,.008],[.168,.23,.041],[.262,.352,.027],
     [.205,.447,.008],[.074,.492,.035],[-.079,.61,.057],[-.097,.705,.044],
     [.06,.856,.012],[.14,.982,0],[.121,1.047,-.021],[.037,1.144,-.036],
     [.027,1.208,-.06],[.048,1.307,-.06],[.188,1.463,-.07],[.313,1.587,-.068]]
  const centerline:V[]=[]
  for (let j=1;j<trunk.length;j++) {
    const a=trunk[j-1], b=trunk[j]
    centerline.push(add(root,add(mul(a,.73),mul(b,.27))),add(root,add(mul(a,.27),mul(b,.73))))
  }
  d.tube(m.wood,centerline,t=>.098*(1-t)**1.16+.009,bark,9)
  for(let i=0; i<8; i++) {
    const a=2.4*i, reach=.226+rand()*.098
    d.tube(m.wood,arc(4,t=>add(root,[(1-t)*.08+Math.cos(a)*reach*t,.18*(1-t)**2-.019*t,
      Math.sin(a+.37*t)*reach*t])), t=>.042-.039*t,bark,5)
  }
  // Each successive branch has its own local slope, reach and spray size.
  const arms = [
    [3,.696,.554,.003,.32],[4,.06,.709,-.212,.254],[6,-.683,.84,.048,.387],
    [7,-.837,1.059,.091,.276],[8,-.285,1.024,-.146,.233],[9,.756,1.094,.098,.34],
    [10,.531,1.278,-.094,.237],[12,-.355,1.378,.034,.311],
    [13,-.181,1.564,.06,.208],[14,.316,1.632,-.051,.343],
  ]
  for (const [joint,dx,h,dz,size] of arms) {
    const b=trunk[joint]
    const tip=(t:number):V=>add(root,[b[0]+(dx-b[0])*t,b[1]+(h-b[1])*t-.067*Math.sin(t*pi),
      b[2]+(dz-b[2])*t+.037*Math.sin(t*7)])
    d.tube(m.wood,arc(7,tip), t=>.032*(1-t)**1.5+.004,bark,5)
    for(let i=0;i<8;i++) {
      const a=2.37*i+rand()*.3, offset=size*(.04+.63*i/7)
      const p=tip(.53+.47*rand())
      const q=add(tip(1),[offset*Math.cos(a),.042-.204*offset+.081*rand(),offset*Math.sin(a)*.58])
      d.tube(m.wood,[p,[(p[0]+q[0])*.5,p[1]*.7+q[1]*.3,(p[2]+q[2])*.5],q],.005,bark,4)
      const length=size*(.54+.26*rand())
      for(let j=0;j<15;j++) {
        const theta=2.405*j+rand()*.47
        const side=Math.sin(theta), forward=Math.cos(theta)
        const lift=-.42+1.11*rand()
        const reach=length*(.72+.52*rand())*(1.25-.36*lift)
        const c:V=[.397+.43*lift,.68+.52*lift,.44+.28*lift]
        const tone=(.62+rand()*.43)*(.77+.21*h)
        d.sheet(m.leaves,2,4,(u,v)=>{
          const w=(2*u-1)*(.004+.16*Math.sin(pi*v))
          const pt=add(q,mul([forward*v+side*w,v*(lift+.73*(1-v))-.23*w,(side*v-forward*w)*.522],reach))
          const slope=lift+.73*(1-2*v)
          return [pt,unit([-forward*slope,.84,-side*slope]),mul(c,tone*(.39+.87*v))]
        })
      }
    }
  }
}

function volumes(d:Drawing,m:Finishes,left:number,y:number,z:number) {
  const palette:V[]=[indigo,brass,[.122,.215,.206],[.713,.691,.581],indigo,[.369,.109,.085],brass]
  let x=left
  const rand=seed(589)
  for (let i=0; i<7; i++) {
    const w=.045+rand()*.061, h=.281+rand()*.163, depth=.227+rand()*.064
    const mid:V=[x+w*.5,y+h/2,z+.029*rand()]
    const tint=palette[i]
    d.box(m.fabric,mid,[w,h,depth],0,tint)
    d.box(m.pearl,add(mid,[0,.003,.008]),[w-.014,h-.002,depth-.017],0,.69)
    for (const dy of [.16,.222,.86]) {
      d.box(m.bronze,[mid[0],y+dy*h,mid[2]-depth/2],[w-.016,.004,.004])
    }
    d.box(i===1||i===6?m.steel:m.pearl,[mid[0],y+h*.54,mid[2]-depth/2],[w*.26,h*.24,.003],0,.64)
    x+=w+.005
  }
  for (let j=0; j<3; j++) {
    const frame=d.wall([x+.293,y+.032+j*.064,z+.019],.13*Math.sin(j*4.3))
    frame.box(m.fabric,[0,0,0],[.442,.064,.277],.004,palette[j+2])
    frame.box(m.pearl,[.008,0,-.005],[.428,.044,.272],0,.83)
  }
}

function pendant(d:Drawing,m:Finishes,x:number,top:number,z:number) {
  const h=top-1.796
  const p:V=[x,h,z]
  d.lathe(m.bronze,p,[[.019,.352],[.012,.443],[.012,1.681],[.074,1.722],[.074,1.793]],.84,12)
  d.lathe(m.ebony,p,[[.012,.04],[.176,.082],[.18,.134],[.123,.287],[.081,.354],[.036,.39],[.014,.43]],1)
  // Pearl diffuser with a champagne rim. Shade colours continue into the recessed cove.
  d.sheet(m.lamps,33,17,(u,v)=>{
    const a=u*tau,b=v*2.32-pi*.5
    const n:V=[Math.cos(a)*Math.cos(b),Math.sin(b),Math.sin(a)*Math.cos(b)]
    const shade=(.68+.36*Math.sin(v*pi))*(.94+.06*Math.cos(a*12))
    return [add(p,mul(n,.275)),n,[shade,.78*shade,.615*shade]]
  },true)
  d.lathe(m.bronze,p,[[.207,.133],[.272,.147],[.272,.158],[.151,.282],[.086,.357],[.041,.42],[.011,.421]],brass,36)
  d.lathe(m.bronze,p,[[.083,-.269],[.028,-.283],[.018,-.371],[0,-.382]],1,14)
  for(let i=0;i<12;i++){
    const a=i*tau/12
    d.tube(m.bronze,arc(8,t=>{
      const w=(.724*t-.494)*pi, r=.279*Math.cos(w)
      return add(p,[r*Math.cos(a),.279*Math.sin(w),r*Math.sin(a)])
    }),.0028,brass,4)
  }
}

export function archive(d:Drawing,m:Finishes,s:number) {
  const x=s*5.72
  const open=s>0 ? 3.187 : 3.343
  const mid=s*(3.341+open*.5),edge=3.341+open
  const top=s>0?3.4:3.707
  const counter=.934
  d.box(m.ebony,[x,2.637,7.937],[5.018,5.302,.179])
  d.box(m.ebony,[x,.445,7.439],[4.917,.784,.756],.018)
  d.box(m.lamps,[x,.16,7.096],[4.83,.025,.052])
  d.box(m.bronze,[x,.818,7.44],[4.95,.047,.988])
  d.box(m.pearl,[x,.887,7.44],[5.0,.094,1.03],.018)
  for (let i=0; i<4; i++) {
    const cx=x+(i-1.5)*1.236
    d.box(m.wood,[cx,.487,7.108],[1.225,.623,.311],.012,.57+.051*i)
    d.box(m.ebony,[cx,.758,6.944],[.776,.023,.029])
    d.box(m.bronze,[cx,.758,6.93],[.731,.009,.011])
  }
  // The recessed stone vault and bent walnut ends leave both sculptures free in silhouette.
  d.sheet(m.alabaster,21,7,(u,v)=>{
    const k=(u-.5)*2, a=.52+.11*v+.041*Math.cos(k*2.7)
    const shade:V=s>0 ? [a*.97,a*.817,a*.66]:[a*.89,a*.98,a*.98]
    return [[mid+k*(open*.5+.01),.925+v*(top-.91),7.802-.122*k**8],unit([-.641*k**7,0,-1]),shade]
  },true)
  const rand=seed(s+38)
  for (const x1 of [3.28,edge+.047,8.16]) {
    d.box(m.wood,[s*x1,2.694,7.501],[.117,3.523,.702],.013,.634)
    d.box(m.bronze,[s*x1,2.69,7.138],[.022,3.49,.029])
  }
  const endX=s*(8.115+edge+.104)*.5
  const endWidth=8.115-edge-.104
  d.box(m.ebony,[endX,2.693,7.763],[endWidth,3.52,.21])
  const battens=18
  for(let i=0;i<battens;i++){
    const dx=endWidth/battens
    d.box(m.wood,[endX+s*dx*(i-(battens-1)/2),2.693,s>0 ? 7.55 : 7.661],
          [dx*.732,3.518,.285],0,.53+.21*rand())
  }
  d.box(m.lamps,[s*(edge+.087),2.693,7.322],[.018,3.501,.047])
  d.box(m.wood,[mid,(top+4.5)/2,7.529],[open+.013,4.49-top,.616],.014,.644)
  d.box(m.steel,[mid,top+.046,7.359],[open+.032,.093,.494],.013)
  d.box(m.bronze,[mid,top+.046,7.106],[open,.017,.014])
  d.box(m.lamps,[mid,top-.007,7.328],[open-.11,.025,.053])
  d.box(m.wood,[x,4.898,7.594],[4.981,.917,.521],0,.755)
  d.box(m.ebony,[x,4.438,7.211],[4.985,.074,.153])
  d.box(m.bronze,[x,4.422,7.119],[4.97,.012,.029])
  if(s>0) {
    orrery(d,m,mid,counter,7.375)
    volumes(d,m,endX-.58,counter,7.175)
    d.box(m.wood,[endX,1.91,7.326],[endWidth+.008,.088,.564],.014,.74)
    d.box(m.bronze,[endX,1.912,7.036],[endWidth,.014,.021])
    d.box(m.lamps,[endX,1.854,7.161],[endWidth-.125,.023,.046])
    d.lathe(m.clay,[endX+.156,1.954,7.253],[[.152,0],[.207,.087],[.214,.23],[.176,.344],
      [.061,.433],[.043,.631],[.051,.656],[.034,.655],[.024,.38]],celadon,26)
    d.lathe(m.bronze,[endX-.134,1.954,7.195],[[.074,0],[.107,.054],[.124,.121],
      [.098,.175],[.035,.258],[.027,.318],[.007,.312]],1,20)
  } else {
    bonsai(d,m,mid+.153,counter,7.369)
    pendant(d,m,endX,4.397,7.215)
  }
}
