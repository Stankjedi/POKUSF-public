import { InstancedMesh, Matrix4, type Group } from 'three'
import { Drawing, arc, seed, tau, unit, type V } from './geometry'
import type { Finishes } from './finishes'

// Screen-space horizons would move with the camera. This curved backdrop and the
// separate towers/trams stay in world space so the glass reads correctly on an orbit.
export function skyline(draw: Drawing, m: Finishes, group: Group) {
  const bands: [number, number, number][] = [
    [-80,0,0],[-72,.064,.28],[-57,.174,1],
    [1.5,.6,1], [32,.856,1], [41,.935,.68], [49,1,0],
  ]
  const radius = 143
  draw.sheet(m.city, 143, bands.length, (s,t) => {
    const a = (s-.5)*4.1
    const [height,v,opacity] = bands[Math.round(t * (bands.length - 1))]
    const u = a/2.945+.5
    return [[radius*Math.sin(a),height,-radius*Math.cos(a)-5],[-Math.sin(a),0,Math.cos(a)],
            1, u<0 ? -u : u>1 ? 2-u : u,v,opacity]
  })

  // The window is tall enough to see the zenith and the streets directly below.
  draw.sheet(m.outer, 62, 36, (u,v)=>{
    const az = u*tau, el = (v-.5)*Math.PI
    const x = Math.sin(az)*Math.cos(el), z = -Math.cos(az)*Math.cos(el), y = Math.sin(el)
    const f = Math.max(0,1-Math.abs(y))
    return [[x*263,y*263,z*263],[-x,-y,-z],[.055+.41*f*f,.113+.54*f*f,.254+.68*f]]
  })
  draw.sheet(m.district, 7, 7, (s,t)=>[
    [(s-.5)*504,-82,35-t*262],[0,1,0],[.81,.87,.94],s,.44+.56*t,
  ])
  const next = seed(240)
  for(let i=0;i<360;i++){
    const az = (next()-.5)*3.8, el = .38+next()*1.12
    const r = (.052+next()**4*.13)/200
    const b = .53+next()*.47
    draw.sheet(m.outer,2,2,(u,v)=>{
      const a = az+(u-.5)*r/Math.cos(el), e = el+(v-.5)*r
      const x = Math.sin(a)*Math.cos(e), y = Math.sin(e), z = -Math.cos(a)*Math.cos(e)
      return [[x*200,y*200,z*200],[-x,-y,-z],[b*.83,b*.94,b]]
    })
  }

  const gold: V = [.99,.8,.55], silver: V = [.56,.67,.8], blue: V = [.19,.29,.44]
  function tower(x: number, z: number, top: number, width: number, crown: number, split = false) {
    const r = width / 2
    draw.sheet(m.towers, 33, 6, (s,t) => {
      const a = tau*s
      const n: V = [Math.sin(a),0,Math.cos(a)]
      const fade = (.58+.42*t)*(.86+.19*Math.sin(3*a+.2)+.44*Math.cos(1.5*a-.73)**8)
      const w = r*(1+.45*(1-t)**4+.026*Math.cos(8*a))
      return [[x+n[0]*w,-85+(85+top)*t,z+n[2]*w],n,fade,s+Math.round(width*1.6)/16,t*1.81]
    })
    const bands = split ? [0,-1.78,-11.36,-19.7] : [0,-8.26,-19.5]
    for (const y of bands) {
      const wid = y === 0 ? 1.084 : 1.058
      draw.lathe(m.outer,[x,top+y,z],[[r*.976,-.36],[r*wid,-.19],[r*wid,-.03],[r*.972,.021]],blue,24)
      draw.lathe(m.outer,[x,top+y,z],[[r*wid,-.052],[r*(wid+.005),.016],[r*.992,.025]],gold,24)
    }
    draw.lathe(m.outer,[x,top,z],[[r*1.04,0],[r*.98,.11],[r*.73,.28],[.05,.26]],silver,24)
    draw.lathe(m.outer,[x,top,z],[[r*.84,.06],[r*.85,.25],[r*.79,.32],[.04,.32]],blue,24)
    draw.lathe(m.outer,[x,-82,z],[[r*2.22,0],[r*2.21,.38],[r*1.65,1.79],[r*1.23,2.02]],blue,20)
    if (split) {
      // Four twisted flutes curl around a slender glazed lantern. Their thickness
      // and highlights vary along their length instead of using a flat silhouette.
      for(let j=0;j<4;j++) {
        const centerline=(t:number,angle:number):V=>{
          const a = .5*Math.PI*j-.69+1.29*t
          const width = r*(.19*(1-t)**.57+.006)
          const reach = r*(.815-.42*t*t+.221*Math.sin(3.2*t))+width*.74*Math.cos(angle)
          const side = width*Math.sin(angle)
          return [x+reach*Math.cos(a)-side*Math.sin(a),top+crown*(t*1.08-.035),
            z+reach*Math.sin(a)+side*Math.cos(a)]
        }
        draw.sheet(m.outer,9,18,(u,t)=>{
          const angle=u*tau
          const glint=.31+.71*Math.cos(angle-.84)**6+.16*t
          return [centerline(t,angle),[0,1,0],[.11+.69*glint,.17+.665*glint,.283+.586*glint]]
        },true)
        draw.tube(m.outer,arc(17,t=>centerline(t,1.64)),t=>r*(.014*(1-t)+.004),gold,5)
      }
      draw.sheet(m.towers,25,9,(s,t)=>{
        const a=tau*s, w=r*(.094+.621*(1-t)**1.47)
        return [[x+w*Math.sin(a),top+.202+crown*.679*t,z+w*Math.cos(a)],
          unit([Math.sin(a),.36,Math.cos(a)]),.71+.28*t,s,t*.194]
      })
      draw.lathe(m.outer,[x,top,z],[[r*.202,crown*.51],[r*.108,crown*.625],
        [r*.084,crown*.703],[r*.029,crown*.793],[.004,crown*.924]],silver,16)
      draw.lathe(m.outer,[x,top,z],[[r*.074,crown*.74],[r*.036,crown*.79],[.004,crown*.946]],gold,12)
      for(let i=0;i<12;i++){
        const a = tau*i/12
        const offset = (size: number,y: number): V => [x+r*size*Math.sin(a),top+y,z+r*size*Math.cos(a)]
        const b = i%3===0
        const path=[offset(1.01,-25),offset(1.065,-11.39),offset(1.04,-4.07),
          offset(1.058,-.04),offset(.726,.25),offset(.417,.221+crown*.26),
          offset(.212,.212+crown*.46),offset(.089,.163+crown*.719)]
        draw.tube(m.outer,path,t=>r*(b?.031:.012)*(1.14-.86*t),b?silver:gold,5)
      }
      return
    }
    const rise = crown>4 ? .87 : .62
    const cap = (t: number) => (.045+.73*Math.cos(Math.PI*.5*t)**rise)*r
    draw.sheet(m.outer,41,10,(s,t)=>{
      const a = tau*s
      const glint = .21+.53*Math.cos(a+.7)**6+.29*Math.cos(4*a)**8+.21*t+.19*Math.cos(11*a)**6
      const n: V = [Math.sin(a),t,Math.cos(a)]
      const w = cap(t)
      return [[x+n[0]*w,top+.22+t*crown*.82,z+n[2]*w],unit(n),
        [.107+.74*glint,.145+.64*glint,.219+.5*glint]]
    })
    for (let i=0; i<8; i++) {
      const a = tau*i/8
      const at = (offset: number, y: number): V =>
        [x+Math.sin(a)*offset,top+y,z+Math.cos(a)*offset]
      draw.tube(m.outer, [at(r*1.13,-38),at(r*1.016,-16),at(r*1.016,.036),at(r*.92,.16),at(r*.75,.29)], .047, silver, 5)
      draw.tube(m.outer,arc(9,t=>at(cap(t)+.025,.22+t*crown*.82)),i%2?.023:.051,gold,5)
      if (i%2===0) {
        draw.tube(m.outer, [at(r*1.035,-5),at(r*1.043,.1),at(r*1.04,crown*.43)],t=>.085*(1-t)+.005,gold,5)
      }
    }
    draw.lathe(m.outer,[x,top+.22+crown*.82,z],[[.11*r,-.22],[.09*r,.04],[.049*r,.17],[.028*r,crown*.18],[.001,crown*.58]],gold,12)
  }
  // The forked spire breaks the horizon to the side of the opening portrait.
  tower(-45,-26,10,5.7,5.3)
  tower(44,-22,12,6.8,6)
  tower(26.8,-57,-3,4.4,4.2)
  tower(-29.8,-64,3.55,7.3,10.65,true)
  tower(-14,-39,-12.95,4.1,2.2)
  tower(11,-39,-15,4.9,3.7,true)
  tower(-8,-23,-12,3.1,2.6)
  tower(19,-23,-10,3.6,3.3,true)
  tower(-23,-17,-5.7,5.3,3.2)

  // Viaducts follow a shallow catenary far below the playable space.
  function viaduct(x: number,z: number,tx: number,tz: number,y: number) {
    const path = (lift: number) => arc(26,t=>[
      x+(tx-x)*t, y+lift-1.49*Math.sin(t*Math.PI), z+(tz-z)*t+2.3*Math.sin(t*Math.PI),
    ])
    draw.tube(m.outer,path(0),.325,blue)
    draw.tube(m.outer,path(.193),.19,silver)
    draw.tube(m.outer,path(.38),.052,gold,5)
  }
  viaduct(-29.8,-64,-14,-39,-15)
  viaduct(-14,-39,11,-39,-19)
  viaduct(11,-39,26.8,-57,-23)
  viaduct(-8,-23,19,-23,-32)
  viaduct(19,-23,44,-22,-29)

  const tram = (()=>{
    const d = new Drawing()
    const glass: V = [.31,.43,.61]
    d.box(m.outer,[0,0,0],[1.52,.13,.25],.031,silver)
    d.box(m.outer,[.1,.061,0],[1.16,.104,.19],.026,glass)
    for (const side of [-1,1]) {
      d.box(m.outer,[-.12,.01,side*.13],[1.12,.035,.035],0,gold)
      d.box(m.outer,[-.62,.04,side*.18],[.47,.027,.17],0,blue)
      d.box(m.outer,[-.87,.044,side*.19],[.059,.04,.126],0,[.37,.94,1])
    }
    const [single] = d.meshes()
    const fleet = new InstancedMesh(single.geometry,m.outer,5)
    fleet.name = 'Residence / Transit'
    fleet.frustumCulled = false
    fleet.renderOrder=1
    group.add(fleet)
    return fleet
  })()
  const flights=Array.from({length:tram.count},(_,i)=>({
    direction:i%2?-1:1,
    transform:new Matrix4().makeRotationY(i%2?Math.PI:0),
    speed:2.2+i*.4, offset:45.6*i+47, altitude:-.5+Math.sin(i*3.9)*5.3,
  }))
  return (seconds:number) => {
    for(let i=0;i<flights.length;i++){
      const f=flights[i]
      const travel=(seconds*f.speed+f.offset)%188-94
      f.transform.setPosition(f.direction*travel,f.altitude+travel*.025,-61-10*i)
      tram.setMatrixAt(i,f.transform)
    }
    tram.instanceMatrix.needsUpdate=true
  }
}
