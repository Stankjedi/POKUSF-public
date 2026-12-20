interface HairCard {
  material: {name:string}
  getVerticesData(name:string):ArrayLike<number>|undefined
}

/** GPU sweep data, in the undeformed glTF coordinate system.
 * Each row is a skinned longitudinal guide reconstructed from the exported
 * ribbon's UV grid. Four texels per station hold its center, lateral axis,
 * curvature and tangent. Armature indices stay in the original skin's order.
 */
export const stations = 36
export const metadataWidth = 512

interface Grid {
  vertices: ArrayLike<number>
  joints: ArrayLike<number>
  weights: ArrayLike<number>
  start: number
  cols: number
  rows: number
  layer: number
}

function cards(mesh: HairCard, layer: number): Grid[] {
  const vertices = mesh.getVerticesData('position')
  const joints = mesh.getVerticesData('matricesIndices')
  const weights = mesh.getVerticesData('matricesWeights')
  const uv = mesh.getVerticesData('uv')
  if (!vertices || !joints || !weights || !uv) return []
  const n = vertices.length / 3
  const result: Grid[] = []
  // Blender's indexed exports retain the transverse rows. At a new card
  // v returns to zero. A reversed U on a lock doesn't reverse root and tip.
  for (let start = 0; start < n;) {
    let last = start + 1
    while (last < n && uv[2 * last + 1] >= uv[2 * last - 1]) last++
    let cols = 1
    while (start + cols < last && uv[2*(start+cols)+1] === uv[2*start+1]) cols++
    const rows = (last-start)/cols
    if (Number.isInteger(rows) && rows >= 8 && cols >= 3)
      result.push({ vertices, weights, joints, start, cols, rows, layer })
    start = last
  }
  return result
}

// Estimate ambient light lost to the nearby locks in the undeformed groom.
// Accumulate the surface area of the children in a coarse lattice and trace
// a very short ray out of the style. This is secondary attenuation, distinct
// from the shadow map and the directional glints that follow the animation.
function ambientReach(frames: Float32Array, populations: Uint16Array) {
  const pitch=.013
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  for(let i=0;i<frames.length;i+=16){
    x0=Math.min(x0,frames[i]);x1=Math.max(x1,frames[i])
    y0=Math.min(y0,frames[i+1]);y1=Math.max(y1,frames[i+1])
    z0=Math.min(z0,frames[i+2]);z1=Math.max(z1,frames[i+2])
  }
  const cols=12+Math.ceil((x1-x0)/pitch)
  const rows=12+Math.ceil((y1-y0)/pitch)
  const plane=cols*rows
  const grid=new Float32Array(plane*(12+Math.ceil((z1-z0)/pitch)))
  // Sample a short trapezoid's worth of fibers along the guide. Three taps
  // across the sweep keep the exposed edge of a broad lock open to light.
  for(let i=0;i<frames.length;i+=16){
    const station=i/16
    const width=populations[Math.floor(station/stations)]*.000068
    const length=.5*Math.hypot(frames[i+12],frames[i+13],frames[i+14])
    const contribution=width*length/(pitch*pitch*3)
    const n=length>pitch ? 2 : 1
    for(let j=0;j<n;j++)for(let w=-1;w<=1;w++){
      const f=n===1?0:(j-.5)*.25
      const u=.62*w
      const px=(frames[i]+u*(frames[i+4]+u*frames[i+8])+f*frames[i+12]-x0)/pitch
      const py=(frames[i+1]+u*(frames[i+5]+u*frames[i+9])+f*frames[i+13]-y0)/pitch
      const pz=(frames[i+2]+u*(frames[i+6]+u*frames[i+10])+f*frames[i+14]-z0)/pitch
      const slot=6+Math.round(px)+cols*(6+Math.round(py))+plane*(6+Math.round(pz))
      grid[slot]+=contribution/n
    }
  }
  const tau=new Float32Array(frames.length/16)
  for(let i=0;i<frames.length;i+=16){
    const dx=frames[i],dy=Math.max(0,frames[i+1]-1.612),dz=frames[i+2]-.033
    const inverse=1/Math.max(.015,Math.hypot(dx,dy,dz))
    const x=6+(frames[i]-x0)/pitch,y=6+(frames[i+1]-y0)/pitch,z=6+(frames[i+2]-z0)/pitch
    let depth=0
    for(let r=.68;r<4.1;r+=.77) {
      const distance=r*inverse
      const p=x+dx*distance,q=y+dy*distance,s=z+dz*distance
      const index=(p|0)+(q|0)*cols+(s|0)*plane
      const a=p-(p|0),b=q-(q|0),c=s-(s|0)
      const front=(1-b)*(grid[index]*(1-a)+grid[index+1]*a)+
        b*(grid[index+cols]*(1-a)+grid[index+cols+1]*a)
      const back=(1-b)*(grid[index+plane]*(1-a)+grid[index+plane+1]*a)+
        b*(grid[index+plane+cols]*(1-a)+grid[index+plane+cols+1]*a)
      depth+=((1-c)*front+c*back)*(1-r*.19)
    }
    tau[i/16]=Math.exp(-depth*.54)
  }
  for(let i=0;i<tau.length;i++){
    const a=i%stations>0?i-1:i,b=i%stations<stations-1?i+1:i
    frames[16*i+3]+=(tau[a]+tau[i]*2+tau[b])*.125
  }
}

function guide(grid: Grid, data: Float32Array, start: number, lo: number, hi: number) {
  const { start: base, vertices, weights, joints, rows, cols } = grid
  function read(row: number, u: number, axis: number) {
    const i = Math.min(cols-2, Math.floor(u))
    const a = 3 * (base + row * cols + i) + axis
    return vertices[a] + (vertices[a+3]-vertices[a])*(u-i)
  }
  const mid = (lo+hi)/2
  for (let i=0;i<stations;i++) {
    const p = i * (rows-1)/(stations-1)
    const a = Math.min(rows-2, Math.floor(p)), b = a+1, t = p-a
    const o = start + i*16
    for (let d=0;d<3;d++) {
      const l = read(a,lo,d)*(1-t) + read(b,lo,d)*t
      const m = read(a,mid,d)*(1-t) + read(b,mid,d)*t
      const r = read(a,hi,d)*(1-t) + read(b,hi,d)*t
      data[o+d] = m
      data[o+4+d] = .5*(r-l)
      data[o+8+d] = .5*(l+r)-m
    }
    // Adjacent samples can straddle a joint. Merge their weighted rows;
    // this groom has two nonzero weights per authoring vertex, three at
    // an interpolated boundary. Pack the small residual with its index.
    const k = 4*(base + a*cols)
    const next = k + 4*cols
    let id0 = joints[k], id1 = -1, id2 = -1, w1=0, w2=0
    for (let c=0;c<4;c++) {
      const j = (c<2?k:next)+(c&1)
      const w = weights[j]*(c<2?1-t:t)
      if (w<=1e-6 || joints[j]===id0) continue
      if (id1<0 || id1===joints[j]) { id1=joints[j]; w1+=w }
      else { id2=joints[j]; w2+=w }
    }
    data[o+3] = id0
    data[o+7] = Math.max(0,id1)
    data[o+11] = w1
    data[o+15] = id2<0 ? 0 : id2 + .5*w2
  }
}

// Blend the outer crown onto the long fall and the locks draped over each
// shoulder. The join starts where both guides still follow the head. Below
// it the new fibers inherit the animated weights of the receiving guide.
function combTransitions(data: Float32Array, regions: Uint8Array) {
  const stride = 16*stations
  const splice=Math.round(.46*(stations-1)), extent=stations-1-splice
  const sample=Math.round(.17*(stations-1))
  const shoulders:number[] = [], back:number[] = []
  for(let i=0;i<regions.length;i++) {
    const index=i*stride
    const tip=index+stride-16
    if(regions[i]===2) shoulders.push(index)
    if(regions[i]===4 && data[tip+1]<1.32 && data[tip+2]<0) back.push(index)
  }
  for(let i=0;i<regions.length;i++) {
    const crown=i*stride
    if(regions[i]===4 && data[crown]<-.05 && data[crown+stride-15]>1.49) {
      // Keep the soft lining behind the exposed ear at its upper end.
      for(let j=0;j<stations;j++) {
        const a=crown+j*16
        const u=Math.min(1,Math.max(0,(data[a+1]-1.54)/.056))
        const v=Math.min(1,Math.max(0,(1.665-data[a+1])/.039))
        const tuck=u*u*(3-2*u)*v*v*(3-2*v)
        data[a+2]-=.020*tuck
        data[a+6]*=1-.58*tuck
        data[a+10]*=1-.58*tuck
      }
    }
    if(regions[i]!==3)continue
    const anchor=crown+(splice+sample)*16
    const tipZ=data[crown+stride-14], pivotZ=data[anchor+2]
    // Long crown guides are already weighted to the back fall by the
    // artist. Preserve that transition, including its timing on turns.
    if(data[crown+stride-15]<1.465 && tipZ<-.055)continue
    // Only the long hairstyle has over-shoulder guides. Lift its short
    // inner lengths above the rim instead of pulling them down the back.
    if(shoulders.length && pivotZ>.09 && data[anchor]<-.05 && tipZ<0) {
      for(let j=splice-2;j<stations;j++){
        const a=crown+j*16
        const arc=Math.sin(Math.PI*(j-splice+2)/(extent+2))**2
        data[a+1]+=.0054*arc
        data[a+5]*=1-.16*arc
      }
      continue
    }
    // Gathered guides end inside the wrap and must stay attached to it.
    if(shoulders.length && data[crown+stride-15]>1.638 && tipZ<-.057)continue
    const forward=pivotZ>.072 && tipZ<.085 && Math.abs(data[anchor])>.077
    const side=pivotZ>.016 && pivotZ<=.072 && tipZ<.025
    if(!forward && !side && (pivotZ>.016 || tipZ>-.016)) continue
    const x=data[anchor]*(forward?1.09:side?1.12:1.20)
    const z=forward ? .061+.50*(pivotZ-.075) : side ? pivotZ-.062 :
      -.090+.052*Math.min(1.,Math.abs(x)*9.6)**2
    let target=0, error=Infinity
    for(const wave of forward?shoulders:back) {
      const o=wave+sample*16
      const dx=x-data[o], dz=z-data[o+2]
      const score=dx*dx+dz*dz
      if(score<error) {target=wave; error=score}
    }
    if(error>.0016)continue
    const exposed=data[anchor]<0
    const temple=side || exposed && pivotZ>0 && pivotZ<=.016
    const src=anchor+4,dst=target+sample*16+4
    const sign=data[src]*data[dst]+data[src+2]*data[dst+2]<0?-1:1
    for(let j=1;j<=extent;++j) {
      const a=crown+(splice+j)*16, b=target+j*16
      const v=Math.min(1,j/(extent*.74)), t=v*v*(3-2*v)
      const w=(.7+.3*t)*(1-(j/extent)**4)
      for(let d=0;d<3;d++){
        data[a+d]+=(data[b+d]-data[a+d])*t
        data[a+4+d]+= (sign*w*data[b+4+d]-data[a+4+d])*t
        data[a+8+d]+= (w*data[b+8+d]-data[a+8+d])*t
      }
      data[a+2]+=(forward ? .008 : -.007)*Math.sin(Math.PI*j/extent)
      if(temple) {
        // Keep the joined lengths tucked over the exposed ear. Use the
        // guide parameter so the change fades smoothly into both ends.
        const q=Math.min(1,j/(extent*.58))
        const arc=Math.sin(Math.PI*q)**2
        if(exposed) {
          data[a]-=Math.max(.002,data[a]+.0968)*arc
          data[a+1]+=.020*arc
          data[a+2]-=.026*arc
          for(let d=0;d<3;d++)data[a+d+4]*=1-.64*arc
        } else data[a]+=.0048*arc
      }
      // Delay the transition to moving weights until the exposed ear is
      // clear. The receiving chain keeps its original reach below the nape.
      let binding=b
      if(temple && exposed) {
        const q=Math.min(1,Math.max(0,(j-3)/(extent*.48)))
        binding=target+16*Math.round(j*q*q*(3-2*q))
      }
      for(let d=3;d<16;d+=4)data[a+d]=data[binding+d]
    }
    // Smooth only the outer join, keeping its endpoints and skin weights.
    // This runs once per guide atlas, before the tangents are evaluated.
    if(exposed && !forward) {
      for(let pass=0;pass<4;pass++)for(let d=0;d<3;d++){
        let left=data[crown+(splice-4)*16+d]
        for(let j=splice-3;j<stations-3;j++){
          const a=crown+j*16+d, point=data[a]
          data[a]=.5*point+.25*(left+data[a+16])
          left=point
        }
      }
    }
  }
}

function tangents(data: Float32Array, start: number) {
  for (let i=0;i<stations;i++) {
    const o = start + i*16, a = i?o-16:o, b = i<stations-1?o+16:o
    for (let d=0;d<3;d++) data[o+12+d] = data[b+d]-data[a+d]
  }
}

// The fallback asset has a fully opaque inner fall. With the strands on,
// taper only this lining, so looking into the ends of the hair during a
// dodge reveals the individual fibers rather than a row of pointed cards.
// Skinning, the scalp, all outer guides and their shadow casts stay intact.
function taperLining(guides: Grid[]) {
  let lining: { original: Float32Array, tapered: Float32Array } | undefined
  for (const {layer,cols,rows,vertices,start} of guides) {
    if(layer!==0 || cols>18)continue
    const center=3*(start+(rows-1)*cols+Math.floor(cols/2))
    if(vertices[center+1]>1.4 || vertices[center+2]>-.045)continue
    lining ??= {original:new Float32Array(vertices),tapered:new Float32Array(vertices)}
    const dst=lining.tapered
    for(let i=0;i<rows;i++) {
      const row=3*(start+i*cols)
      const axis=row+3*Math.floor(cols/2)
      const t=i/(rows-1)
      const fade=Math.max(0,Math.min(1,(t-.24)/.61))
      const radius=1.-fade*fade*(3-2*fade)
      for(let j=0;j<cols;j++)for(let d=0;d<3;d++) {
        const o=row+j*3+d
        dst[o]=vertices[axis+d]+(vertices[o]-vertices[axis+d])*radius
      }
    }
  }
  return lining
}

// Match the explicit float32 operations in the Blender curve generator.
// Computing the fractional part after fused shader operations sometimes
// wraps a near-one random value to zero, shortening a tip by 26 mm.
const f32=Math.fround
function variation(value:number) {
  const x=f32(value*f32(.1031))
  let p=x-Math.floor(x)
  p=f32(p*f32(p+f32(33.33)))
  const y=f32(2*p*p)
  return y-Math.floor(y)
}

/** Two neighbouring texels hold each strand's inputs. Shuffle only at
 * creation so the distant LOD keeps a representative sample of each lock. */
export function makeGroom(meshes: HairCard[], tied=false, pony=false) {
  let state = 926581
  const rand = () => ((state = (Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
  const guides = meshes.flatMap(m => {
    const kind = m.material?.name.split(' · ').at(-1) ?? ''
    const layer = ['base', 'silk', 'feather', 'veil'].indexOf(kind)
    return layer < 0 ? [] : cards(m,layer)
  })
  let total = 0
  for (const grid of guides) total += grid.cols > 18 ? grid.cols-1 : 1
  if (!total) return null
  const frames = new Float32Array(16*stations*total)
  const populations = new Uint16Array(total)
  const regions = new Uint8Array(total)
  const sizes = new Float32Array(total)
  let id = 0, totalFibers=0
  for (const grid of guides) {
    const cap = grid.cols > 18
    const count = cap ? grid.cols-1 : 1
    const layer = grid.layer
    for (let q=0;q<count;q++,id++) {
      const begin = 16*id*stations
      guide(grid,frames,begin,cap?q:0,cap?q+1:grid.cols-1)
      const mid = begin+Math.floor(stations*.5)*16
      const end = begin+(stations-1)*16
      const top = frames[begin+1] > 1.690
      const fringe = frames[end+1]>1.55 && frames[end+2]>.101 && Math.abs(frames[end])<.086
      const wisp = layer===3 && frames[end+1]>1.426 && frames[end+1]<1.554 && frames[end+2]>.044
      // The low tie gathers the crown. Only its loose tail uses the rear shader.
      const fall = pony && !cap && frames[end+1]<1.36
      const bangs = !fall && !cap && (fringe || wisp || (tied && frames[end+1]<1.61))
      const ear = frames[mid] < -.065 && frames[mid+2]>.018
      const front = frames[end+2]>.075 && frames[end+1]<1.4
      const width = Math.hypot(frames[mid+4],frames[mid+5],frames[mid+6])
      // The fractional part of the guide ID is independent of the bone data.
      // It carries the region into the shader without consuming a new sample.
      const kind = cap ? 0 : fall ? 4 : bangs ? 1 : front ? 2 : top || tied ? 3 : 4
      regions[id] = kind
      const roots = cap ? 39 : bangs ? (layer===3?24:43) :
        Math.round((front? 1.43:1) * (top ? 1.16:1) *
          [94, 143, 85, 39][layer] * Math.min(1.45, .47+width*47))
      populations[id] = roots
      sizes[id]=bangs ? .69 : ear ? .84 : 1
      totalFibers+=roots
    }
  }
  // These tracks already converge on the band. Splicing would bridge the tie.
  if(!pony)combTransitions(frames,regions)
  for(let i=0;i<total;i++)tangents(frames,16*stations*i)
  ambientReach(frames,populations)
  const rows = Math.ceil(2*totalFibers/metadataWidth)
  const metadata = new Float32Array(4*metadataWidth*rows)
  // Accumulate from the interior to the outermost curves, first in back,
  // then at the front. A global shuffle would superpose every crossing in
  // a wave. Small, stable depth groups keep the front layer coherent while
  // still sampling every lock at a distance. No per-frame sort or uploads.
  const depth = new Float32Array(total)
  for(let i=0;i<total;i++) {
    const z=(t:number)=>frames[(i*stations+Math.round(t*(stations-1)))*16+2]
    const average=.22*z(.42)+.31*z(.58)+.25*z(.72)+.22*z(.85)
    const region=regions[i]
    depth[i] = region===4 ? -average : region===2 ? 1.+average :
      region===1 ? 1.6+average : z(.6)<0 ? .4-average : 1.3+z(.43)
  }
  const order=Array.from({length:total},(_,i)=>i).sort((a,b)=>depth[a]-depth[b])
  const section=Math.ceil(totalFibers/24)
  let n=0
  for(const i of order) {
    const region=regions[i], roots=populations[i]
    const cap=region===0, bangs=region===1, group=variation(i+11)
    for(let k=0;k<roots;k++,n++) {
      const lane=((k+rand())/roots)*2-1
      const u=cap ? lane : lane*(.79+.344*Math.abs(lane))
      const radius=(.72+.52*rand())*sizes[i]
      const loose=rand()<(cap ? .023 : bangs ? .037 : .031)
      const base=n-n%section
      const j=8*(base+Math.floor(rand()*(n-base+1)))
      for(let c=0;c<8;c++) metadata[8*n+c]=metadata[j+c]
      // A quarter-step marks the loose style. Keep the rounded region and
      // row unchanged, including on style swaps and at reduced LOD.
      metadata[j]=i+region*.125+(tied ? 0 : .03125)
      metadata[j+1]=u
      const sample=f32(rand())
      metadata[j+2]=sample
      metadata[j+3]=loose ? -radius : radius
      metadata[j+4]=variation(f32(sample*f32(113.7)))
      metadata[j+5]=variation(f32(f32(sample*137)+f32(.51)))
      metadata[j+6]=variation(f32(f32(sample*237)+f32(.27)))
      metadata[j+7]=group
    }
  }
  return { frames, metadata, totalFibers, count:total, rows, section, lining:taperLining(guides) }
}
