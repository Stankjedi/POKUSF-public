import type { Session } from './three/session'
import type { Motion } from './movement'
import type { Look } from './looks'
import type { Recording } from './audio/print'
import type { InstancedMesh } from 'three'

type Instrument=Exclude<keyof Recording,'impulse'>
type Score={ [K in Instrument]:AudioBuffer[] }
type Bank={hz:number;stems:Recording}
type Point={x:number;y:number;z:number}
const clamp=(n:number)=>Math.min(1,Math.max(0,n))
const transpose=(semitones:number)=>2**(semitones/12)

function gain(ctx:AudioContext,to:AudioNode,value:number) {
  const stage=new GainNode(ctx,{gain:value})
  stage.connect(to)
  return stage
}
function ramp(p:AudioParam,n:number,now:number,time=.029) {
  if(Math.abs(p.value-n)>.00001)p.setTargetAtTime(n,now,time)
}

// Segment test against the actual room collision volumes. Only rays passing
// below a piece of furniture's top lose high frequencies and direct energy.
function obstructed(game:Session,ear:Point,x:number,y:number,z:number) {
  const dx=x-ear.x,dy=y-ear.y,dz=z-ear.z
  for(const b of game.display.residence.obstacles) {
    if(ear.y>b.height && y>b.height)continue
    const u=b.x-ear.x,v=b.z-ear.z
    if((!dx&&Math.abs(u)>b.halfX)||(!dz&&Math.abs(v)>b.halfZ))continue
    const ix=dx?u/dx:0,rx=dx?Math.abs(b.halfX/dx):Infinity
    const iz=dz?v/dz:0,rz=dz?Math.abs(b.halfZ/dz):Infinity
    const a=Math.max(0,ix-rx,iz-rz),t=Math.min(1,ix+rx,iz+rz)
    if(t>a+.0001 && ear.y+dy*(dy>0?a:t)<b.height)return true
  }
  return false
}

class Emitter {
  readonly input:GainNode
  private filter:BiquadFilterNode
  private panner:PannerNode
  constructor(ctx:AudioContext,to:AudioNode,private cutoff:number,ambient=false) {
    this.panner=new PannerNode(ctx,{
      panningModel:ambient?'equalpower':'HRTF',distanceModel:'inverse',
      refDistance:ambient?4:2,rolloffFactor:ambient?.48:.54,
    })
    this.panner.connect(to)
    this.filter=new BiquadFilterNode(ctx,{type:'lowpass',frequency:cutoff,Q:-3})
    this.filter.connect(this.panner)
    this.input=gain(ctx,this.filter,0)
  }
  at(game:Session,ear:Point,x:number,y:number,z:number,level:number,now:number,attack=.026) {
    const p=this.panner
    const behind=obstructed(game,ear,x,y,z)
    const distance=Math.hypot(x-ear.x,y-ear.y,z-ear.z)
    const hz=behind?Math.min(1050,this.cutoff*.58):this.cutoff/(1+.058*distance)
    ramp(this.filter.frequency,hz,now,attack)
    ramp(this.input.gain,level*(behind?.38:1),now,attack)
    const follow=Math.min(.029,attack)
    ramp(p.positionX,x,now,follow)
    ramp(p.positionY,y,now,follow)
    ramp(p.positionZ,z,now,follow)
  }
}

// A toe rolling off the ground or an IK correction must not create another
// attack. Arm only after a real swing, then trigger at measured tread contact.
class Foot {
  private previous=0
  private peak=0
  private fall=0
  hit(y:number,dt:number,reset:boolean) {
    if(reset) {
      this.peak=this.fall=0
      this.previous=y
    }
    this.peak=Math.max(this.peak,y)
    this.fall=Math.max(this.fall,(this.previous-y)/dt)
    this.previous=y
    if(y>.0018)return 0
    const energy=this.peak>.010?clamp(this.fall*.22+.11)*clamp(this.peak/.047):0
    this.peak=this.fall=0
    return energy
  }
}

// An original, spacious D-major miniature. Pitches are semitones from the
// recorded D4. Leave time for the strings and the apartment to decay.
const tune=[
  [0,7,4,2],[-3,4,0,7],[-7,0,4,9],[-5,2,7,4],
  [0,4,9,7],[-3,0,7,4],[-7,4,2,0],[-5,2,0,7],
]

class Mix {
  readonly output:GainNode
  private readonly buffers={} as Score
  private readonly shoes=[new Foot(),new Foot()]
  private readonly impacts:Emitter[]
  private readonly vest:Emitter
  private readonly window:Emitter
  private readonly breeze:Emitter
  private readonly transit:Emitter
  private readonly glass:Emitter[]
  private readonly score:GainNode
  private readonly keys:StereoPannerNode[]
  private readonly ui:GainNode
  private vehicles?:InstancedMesh
  private look?:Look
  private movement:Motion='Idle'
  private phase=0
  private lastTime=Infinity
  private nextListen=-1
  private nextBeat=0
  private tick=0
  private nextAccent=0
  private nextTouch=0
  private nextStep=0
  private nextRain=0
  private quiet=false
  private seed=407
  private previous:Partial<Record<Instrument,number>>={}

  constructor(private ctx:AudioContext,bank:Bank,music:boolean) {
    const {stems,hz}=bank
    for(const id of Object.keys(stems) as (keyof Recording)[]) {
      if(id==='impulse')continue
      this.buffers[id]=stems[id].map(pcm=>{
        const b=ctx.createBuffer(1,pcm.length,hz)
        b.copyToChannel(pcm,0)
        return b
      })
    }
    this.output=gain(ctx,ctx.destination,0)
    const bus=new DynamicsCompressorNode(ctx,{threshold:-16,knee:6,ratio:3,attack:.003,release:.138})
    bus.connect(this.output)
    const lowCut=new BiquadFilterNode(ctx,{type:'highpass',frequency:105,Q:-3})
    lowCut.connect(bus)
    const room=new ConvolverNode(ctx,{disableNormalization:true})
    // Web Audio requires an impulse at exactly the output device's rate.
    const impulse=ctx.createBuffer(2,Math.ceil(stems.impulse[0].length*ctx.sampleRate/hz),ctx.sampleRate)
    for(let side=0;side<2;side++) {
      const dst=impulse.getChannelData(side),src=stems.impulse[side]
      if(ctx.sampleRate===hz)dst.set(src)
      else for(let i=0;i<dst.length;i++) {
        const pos=i*hz/ctx.sampleRate,k=Math.floor(pos)
        dst[i]=(src[k]+((src[k+1]??0)-src[k])*(pos-k))*hz/ctx.sampleRate
      }
    }
    room.buffer=impulse
    room.connect(gain(ctx,lowCut,.171))
    const direct=gain(ctx,lowCut,1)
    direct.connect(room)
    this.ui=gain(ctx,direct,.029)
    const felt=new BiquadFilterNode(ctx,{type:'lowpass',frequency:2430,Q:-4})
    felt.connect(direct)
    felt.connect(gain(ctx,room,.71))
    this.score=gain(ctx,felt,music?1:0)
    this.keys=[-.25,.23,0].map(pan=>{
      const key=new StereoPannerNode(ctx,{pan})
      key.connect(this.score)
      return key
    })
    this.impacts=[new Emitter(ctx,direct,7510),new Emitter(ctx,direct,7510)]
    this.vest=new Emitter(ctx,direct,4970)
    this.window=new Emitter(ctx,lowCut,1330,true)
    this.breeze=new Emitter(ctx,lowCut,2420,true)
    this.transit=new Emitter(ctx,lowCut,1210,true)
    this.glass=[new Emitter(ctx,lowCut,2770,true),new Emitter(ctx,lowCut,2480,true)]
  }
  start() {
    this.play('city',this.window.input,1,1,0,true)
    this.play('wind',this.breeze.input,1,1,0,true)
    this.play('rail',this.transit.input,1,.985,0,true)
    this.nextBeat=this.ctx.currentTime+.72
  }
  private random() {
    this.seed=Math.imul(this.seed,1664525)+1013904223|0
    return (this.seed>>>0)/4294967296
  }
  private play(k:Instrument,to:AudioNode,level:number,rate:number,at:number,loop=false) {
    const samples=this.buffers[k]
    let i=0
    if(samples.length>1) {
      i=((this.previous[k]??0)+1+Math.floor(this.random()*(samples.length-1)))%samples.length
      this.previous[k]=i
    }
    const source=new AudioBufferSourceNode(this.ctx,{buffer:samples[i],playbackRate:rate,loop})
    source.connect(gain(this.ctx,to,level))
    source.start(at)
    return source
  }
  level(n:number) {this.output.gain.setTargetAtTime(n,this.ctx.currentTime,.018)}
  music(on:boolean) {
    this.score.gain.setTargetAtTime(on&&!this.quiet?1:0,this.ctx.currentTime,.105)
    if(on) {
      this.nextBeat=this.ctx.currentTime+.38
      this.tick-=this.tick%12
    }
  }
  touch(close:boolean) {
    const now=this.ctx.currentTime
    if(now<this.nextTouch)return
    this.nextTouch=now+.14
    this.play('touch',this.ui,.321,(close?.86:1)+.052*this.random(),now)
  }
  cue(kind:'step'|'finish') {
    const at=this.ctx.currentTime
    this.play('piano',this.ui,1.44,transpose(7),at)
    if(kind==='finish') {
      this.play('piano',this.ui,1.48,transpose(4),at+.17)
      this.play('piano',this.ui,1.57,1,at+.37)
    }
  }
  private perform(g:Session,now:number) {
    if(this.nextBeat>now+.126)return
    if(this.nextBeat<now)this.nextBeat=now
    const bar=Math.floor(this.tick/12)%tune.length,slot=this.tick%12
    const pulse=clamp(g.controller.speed/4.35)
    const n=this.nextBeat,night=g.preset==='neon'
    const phrase=slot===0?0:slot===2?1:slot===3?2:slot===7?3:-1
    if(phrase===0||(phrase===1&&bar%3!==1)||(phrase===2&&(bar%2===0||night))||(phrase===3&&pulse>.43)) {
      const key=tune[bar][phrase]
      const weight=phrase===0?.047:phrase===1?.029:.036
      this.play('piano',this.keys[phrase%3],weight*(1.-.24*pulse),transpose(key),n)
    }
    this.tick++
    this.nextBeat+=.792
  }
  private listen(g:Session,ear:Point,now:number) {
    // The listener follows the same right-handed Y-up view as the camera.
    const l=this.ctx.listener
    const room=!g.view.studio&&g.view.mode!=='three'
    const point=g.view.target
    const dx=point.x-ear.x,dy=point.y-ear.y,dz=point.z-ear.z
    const n=Math.max(.00001,Math.hypot(dx,dy,dz)),h=Math.max(.00001,Math.hypot(dx,dz))
    ramp(l.positionX,ear.x,now)
    ramp(l.positionY,ear.y,now)
    ramp(l.positionZ,ear.z,now)
    ramp(l.forwardX,dx/n,now)
    ramp(l.forwardY,dy/n,now)
    ramp(l.forwardZ,dz/n,now)
    ramp(l.upX,-dx*dy/(n*h),now)
    ramp(l.upY,h/n,now)
    ramp(l.upZ,-dz*dy/(n*h),now)
    const p=g.controller.position
    this.vest.at(g,ear,p.x,1.15,p.z,1,now)
    const show=this.quiet?0:room?1:.16
    this.window.at(g,ear,0,1.4,-7.68,.019*show,now,.28)
    const a=g.motion.physics.bearing*Math.PI/180
    this.breeze.at(g,ear,p.x-4*Math.sin(a),1.63,p.z-4*Math.cos(a),.026*g.motion.physics.wind*show,now,.25)
    const rain=g.preset==='neon'&&room?(.019+.008*g.motion.physics.wind)*show:0
    for(let i=0;i<2;i++)this.glass[i].at(g,ear,i?4.45:-4.45,1.87,-7.66,rain,now,.28)
    if(rain&&!this.quiet&&now>=this.nextRain) {
      this.play('rain',this.glass[0].input,1,.86+.14*this.random(),now)
      this.play('rain',this.glass[1].input,1,.91+.12*this.random(),now+.176)
      this.nextRain=now+2.24
    }
    // The most audible transit car excites the window pane in front of it.
    this.vehicles??=g.display.residence.group.getObjectByName('Residence / Transit') as InstancedMesh|undefined
    let x=0,intensity=0
    const fleet=this.vehicles
    if(fleet)for(let i=0;i<fleet.count;i++){
      const m=fleet.instanceMatrix.array
      const d=m[i*16+12]-ear.x
      const k=1/(1+d*d*.0028)*Math.min(1,61/Math.abs(m[i*16+14]))
      if(k>intensity){intensity=k;x=d}
    }
    this.transit.at(g,ear,Math.max(-7,Math.min(7,ear.x+.39*x)),1.9,-7.7,.013*intensity*intensity*show,now,.54)
  }
  update(g:Session,dt:number) {
    const now=this.ctx.currentTime,c=g.controller,m=c.motion
    const paused=g.paused||g.reference.active
    if(paused!==this.quiet) {
      this.quiet=paused
      this.score.gain.setTargetAtTime(g.audio.music&&!paused?1:0,now,.112)
    }
    const ear=g.display.camera.position
    if(now>=this.nextListen) {
      this.nextListen=now+.015
      this.listen(g,ear,now)
    }
    const look=g.actor.state.look
    if(this.look&&look!==this.look) {
      this.play('fabric',this.vest.input,.043,.89,now)
      if(look==='Street'||look==='Nocturne')this.play('links',this.vest.input,.009,1,now+.095)
    }
    this.look=look
    if(g.audio.music&&!paused)this.perform(g,now)
    if(dt<=0||paused)return
    const reset=c.time<this.lastTime
    const start=reset||m!==this.movement||c.phase+.5<this.phase
    const fancy=look==='Nocturne',jeans=look==='Street',bare=look==='Cotton'
    const tempo=Math.max(.62,Math.min(1.5,g.speed))
    for(let i=0;i<2;++i) {
      const p=i===0?g.motion.grounding.left:g.motion.grounding.right
      const weight=this.shoes[i].hit(p.y,dt,reset)
      if(!weight||now<this.nextStep)continue
      if(m!=='Run'&&m!=='Walk'&&m!=='Dodge'&&m!=='Turn'&&m!=='Stop')continue
      // Quiet recovery steps after a brake, launch or pivot don't carry
      // the same weight as a foot accepting a full stride or landing.
      if((m==='Stop'&&c.phase>.54)||(m==='Turn'&&c.phase>.82)||(m==='Dodge'&&c.phase<.4))continue
      this.nextStep=now+(m==='Walk'?.265:.217)/tempo
      const power=clamp(weight*.68+c.speed*.079+(m==='Dodge'?.22:0))
      const rate=(.995+.062*this.random()-.028*power)*(look==='Daily'?1.035:look==='Fit'?.955:1)
      const strength=m==='Stop'?.37:m==='Turn'?.61:m==='Dodge'?.77:1
      const spot=this.impacts[i]
      spot.at(g,ear,p.x,.025,p.z,1,now,.002)
      this.play(bare?'bare':fancy?'hard':'soft',spot.input,(.095+.154*power)*strength*(bare?.84:1),rate,now)
      if((jeans||fancy)&&this.random()<(fancy?.36:.15))
        this.play('links',this.vest.input,.001+.0025*power,rate,now+.066)
    }
    if(start&&now>this.nextAccent&&(m==='Dodge'||m==='Turn'||m==='Stop')) {
      this.nextAccent=now+.12
      if(m==='Dodge')this.play('gust',this.vest.input,.056,.93+.1*this.random(),now)
      else if(!bare)this.play('pivot',this.vest.input,m==='Turn'?.015:.006,.91+.23*this.random(),now)
      this.play('fabric',this.vest.input,m==='Stop'?.004:.011,.91,now+.034)
    }
    this.movement=m
    this.phase=c.phase
    this.lastTime=c.time
  }
}

export class Soundstage {
  private enabled=true
  private level=.65
  private score=true
  private failed=false
  private unlocked=false
  private started=false
  private ctx?:AudioContext
  private mix?:Mix
  private readonly events=new AbortController()
  private worker?:Worker
  private stopTimer?:number
  private inactive=false
  get state() {return this.failed?'unavailable':this.unlocked?this.ctx?.state??'locked':'locked'}
  get output() {return this.started?this.mix?.output:undefined}
  get volume(){return this.level}
  set volume(n:number){if(Number.isFinite(n)){this.level=clamp(n);this.sync()}}
  get muted(){return !this.enabled}
  set muted(mute:boolean){this.enabled=!mute;this.sync()}
  get music(){return this.score}
  set music(on:boolean){this.score=on;this.mix?.music(on)}

  constructor() {
    const {signal}=this.events
    const unlock=(e:Event)=>{
      if(!e.isTrusted||this.failed||document.hidden)return
      if(!this.unlocked || this.ctx?.state==='suspended') {
        this.unlocked=true
        this.sync()
      }
    }
    window.addEventListener('pointerdown',unlock,{signal,capture:true})
    window.addEventListener('keydown',e=>{
      if(e.repeat||e.altKey||e.ctrlKey||e.metaKey)return
      unlock(e)
    },{signal,capture:true})
    document.addEventListener('visibilitychange',()=>this.sync(),{signal})
    const leave=()=>{this.inactive=true;this.sync()}
    const enter=()=>{this.inactive=false;this.sync()}
    window.addEventListener('pagehide',leave,{signal})
    window.addEventListener('pageshow',enter,{signal})
    document.addEventListener('freeze',leave,{signal})
    document.addEventListener('resume',enter,{signal})
    document.addEventListener('click',e=>{
      const act=e.target instanceof Element?e.target.closest<HTMLElement>('#hud [data-act]')?.dataset.act:null
      if(act&&/^(panel|close|look|tone|light|view|mode|style)$/.test(act)&&this.ctx?.state==='running'&&this.enabled)
        this.mix?.touch(act==='close')
    },{signal,capture:true})
    if(typeof AudioContext==='undefined') {this.failed=true;return}
    try {
      const worker=this.worker=new Worker(new URL('./audio/print.ts',import.meta.url),{type:'module'})
      // Prepare the room impulse, HRTF panners and PCM buffers behind
      // the loading screen. No source starts before a trusted input.
      this.ctx=new AudioContext({latencyHint:'interactive'})
      if(this.ctx.state==='running')void this.ctx.suspend().then(()=>this.sync()).catch(()=>{})
      worker.onmessage=(event:MessageEvent<Bank>)=>{
        worker.terminate()
        this.worker=undefined
        if(!this.ctx)return
        try {
          this.mix=new Mix(this.ctx,event.data,this.score)
          this.sync()
        } catch {this.failed=true;this.dispose()}
      }
      worker.onerror=()=>{this.failed=true;this.dispose()}
    } catch {this.failed=true;this.dispose()}
  }
  private sync() {
    const ctx=this.ctx
    if(!ctx||ctx.state==='closed'||!this.unlocked)return
    clearTimeout(this.stopTimer)
    const hidden=this.inactive||document.hidden
    const play=this.enabled&&this.level>0&&!hidden
    this.mix?.level(play?this.level:0)
    if(play) {
      if(ctx.state==='suspended')void ctx.resume().catch(()=>{})
      if(this.mix&&!this.started) {
        this.started=true
        this.mix.start()
      }
    } else if(ctx.state==='running') {
      // A backgrounded document may freeze timers immediately. Suspend
      // synchronously on hiding and reserve the gain ramp for the mute UI.
      if(hidden)void ctx.suspend().catch(()=>{})
      else this.stopTimer=window.setTimeout(()=>void ctx.suspend().catch(()=>{}),120)
    }
  }
  update(game:Session,dt:number) {
    if(this.started&&this.enabled&&this.level>0&&this.ctx?.state==='running')this.mix?.update(game,dt)
  }
  cue(kind:'step'|'finish') {
    if(this.enabled&&this.ctx?.state==='running')this.mix?.cue(kind)
  }
  dispose() {
    this.events.abort()
    clearTimeout(this.stopTimer)
    this.worker?.terminate()
    if(this.ctx&&this.ctx.state!=='closed')void this.ctx.close().catch(()=>{})
    this.ctx=this.mix=this.worker=undefined
  }
}
