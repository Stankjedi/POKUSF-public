// Load edited field recordings and prepare the remaining textures off the
// main thread. See public/credits/Sound.txt for the origin of the recordings.
const hz=24_000
const tau=2*Math.PI
let seed=29413
const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
const noise=()=>2*random()-1

function sample(length:number,at:(time:number)=>number,cycle=false) {
  const n=Math.ceil(length*hz)
  const overlap=cycle?Math.round(.18*hz):0
  const buffer=new Float32Array(n+overlap)
  for(let i=0;i<buffer.length;++i) buffer[i]=at(i/hz)
  // Crossfade stochastic loops with constant power. Fade in transients over
  // a fraction of a millisecond to keep even a hard heel strike click-free.
  if(cycle) {
    for(let j=0;j<overlap;++j) {
      const a=tau*.25*j/overlap
      buffer[j]=buffer[j]*Math.sin(a)+buffer[n+j]*Math.cos(a)
    }
  } else {
    for(let i=0;i<13;i++)buffer[i]*=i/13
    for(let i=0;i<470;i++)buffer[n-1-i]*=i/470
  }
  let peak=1e-6
  for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(buffer[i]))
  const gain=.91/peak
  for(let i=0;i<n;i++)buffer[i]*=gain
  return buffer.subarray(0,n)
}

// First-order low-pass bands and damped modes model the exciter and what
// rings after it. Frequencies here are in Hz, time constants in seconds.
function lowpass(cutoff:number) {
  const k=1-Math.exp(-tau*cutoff/hz)
  let x=0
  return (v:number)=>x+=k*(v-x)
}
function band(lo:number,hi:number) {
  const a=lowpass(lo),b=lowpass(hi),c=lowpass(hi)
  return ()=>{const v=noise();return c(b(v)-a(v))}
}
function mode(t:number,f:number,decay:number) {
  return Math.sin(tau*f*t)*Math.exp(-t/decay)
}
const bell=(t:number)=>1/(1+t*t)
const bump=(t:number)=>bell(t)**2

// Fixed 24 kHz mono PCM16 layout written by tools/audio/make_bank.py. Copy
// each cut to its own transferable array before releasing the source file.
async function recordings() {
  const response=await fetch('/audio/residence.wav')
  if(!response.ok)throw new Error('Could not load the residence recordings')
  const bytes=await response.arrayBuffer()
  const header=new DataView(bytes)
  if(header.getUint32(0)!==0x52494646||header.getUint32(36)!==0x64617461||
     header.getUint32(24,true)!==hz||header.getUint16(34,true)!==16||header.getUint16(22,true)!==1)
    throw new Error('Invalid residence audio format')
  const pcm=new Int16Array(bytes,44)
  let offset=0
  const cut=(seconds:number)=>{
    const a=new Float32Array(Math.round(seconds*hz))
    for(let i=0;i<a.length;i++)a[i]=pcm[offset++]/32768
    return a
  }
  const steps=()=>Array.from({length:8},()=>cut(.35))
  const result={soft:steps(),hard:steps(),city:[cut(14.4)],rail:[cut(5.8)],piano:[cut(4.1)]}
  if(offset!==pcm.length)throw new Error('Truncated residence audio')
  return result
}

// Keep the recorded impact time and room. A bare sole has less tread
// noise and the tile rings for less time. Filter each cut once off-thread.
function skinContact(pcm:Float32Array){
  const pad=lowpass(780),sole=lowpass(1660)
  const result=new Float32Array(pcm.length)
  for(let i=0;i<pcm.length;i++){
    const surface=sole(pcm[i])
    result[i]=(.28*surface+.72*pad(surface))*Math.min(1,(pcm.length-1-i)/1900)
  }
  return result
}

function fabric() {
  const fold=band(530,2180),thread=band(2380,4640)
  const k=.18+random()*.6
  return sample(.36,t=>{
    const air=bump((t-.078)/.055)+k*bump((t-.163)/.068)
    const rustle=.61+.15*Math.sin(t*84)+.18*Math.sin(t*36+k)
    return Math.min(1,37*t)*air*rustle*(fold()+.21*thread())
  })
}

function charm() {
  const shimmer=band(1700,3790),delay=random()*.029+.046
  return sample(.24,t=>{
    const rattle=bump((t-.027)/.015)+.53*bump((t-delay)/.012)
    return Math.min(1,t*84)*rattle*(shimmer()+.11*Math.sin(tau*2410*t))
  })
}

function pivot() {
  const grit=band(340,1460),rub=band(1350,3270)
  return sample(.27,t=>{
    const slip=bump((t-.075)/.043)
    return Math.min(t*59,1)*(slip*grit()+.28*rub()*bump((t-.117)/.073))
  })
}

function gust() {
  const push=band(141,450),rush=band(420,1430),trail=band(1150,2990)
  return sample(.64,t=>{
    const pulse=bump((t-.076)/.067)
    const pass=bump((t-.161)/.094)
    const tail=bump((t-.281)/.14)
    return Math.min(1,24*t)*(1.74*pulse*push()+.55*pass*rush()+.12*tail*trail())
  })
}

// A thin film breaking into small impacts on glass. The diffuse wash and
// the short, variably resonant drops follow separate distributions.
function shower() {
  const hiss=band(840,5000),pane=band(375,2230)
  const field=sample(2.9,t=>(hiss()+.53*pane())*(.68+.23*Math.sin(1.26*t)))
  for(let j=0;j<83;j++) {
    const begin=Math.floor((.08+2.7*random())*hz),f=980+2400*random()
    const amp=.045+.53*random()**4
    for(let k=0;k<1150;k++) {
      const t=k/hz
      field[begin+k]+=amp*(.73*mode(t,f*(1+4.1*t),.006)+.31*mode(t,f*.61,.011)+.23*noise()*Math.exp(-t/.003))
    }
  }
  for(let i=0;i<field.length;i++)field[i]*=Math.min(1,i/(hz*.55),(field.length-i)/(hz*.55))
  return field
}

// Early arrivals from the glazing, ceiling and side walls of the 20 × 16 m
// room, followed by a decorrelated, high-frequency damped stereo tail.
function impulse(side:number) {
  const count=Math.ceil(hz*.93)
  const ir=new Float32Array(count)
  const air=band(323,8051),walls=band(66,2008)
  for(let i=Math.round(.027*hz);i<count;i++) {
    const t=i/hz
    ir[i]=Math.min(1,(t-.027)*44)*(.043*air()*Math.exp(-12*t)+.069*walls()*Math.exp(-7.65*t))
  }
  for(const [distance,gain] of [[4.76,.41],[7.89,-.32],[11.48,.31],[14.33,.22],[18.7,-.26],[22.3,.17]]) {
    const index=Math.floor((distance+.105*side*noise())/343*hz)
    ir[index]=gain
    ir[index+1]=gain*.47
    ir[index+2]=gain*.19
  }
  return ir
}

async function print() {
  const field=await recordings()
  const wind=band(450,1460),breath=band(234,674),tap=band(480,1610)
  return {
    ...field,bare:field.soft.map(skinContact),
    fabric:[fabric(),fabric(),fabric()],links:[charm(),charm(),charm()],
    pivot:[pivot(),pivot()],gust:[gust(),gust()],
    touch:[sample(.124,t=>bump((t-.039)/.026)*(1-Math.exp(-t/.015))*tap())],
    rain:[shower(),shower(),shower()],
    wind:[sample(6.13,t=>(wind()+.69*breath())*(.74+.16*Math.sin(2.1*t)+.07*Math.sin(5.6*t)),true)],
    impulse:[impulse(-1),impulse(1)],
  }
}
export type Recording=Awaited<ReturnType<typeof print>>
print().then(stems=>{
  const transfers=Object.values(stems).flat().map(a=>a.buffer)
  globalThis.postMessage({hz,stems},{transfer:transfers})
},()=>globalThis.postMessage(null))
