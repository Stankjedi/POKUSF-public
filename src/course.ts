import type { Session } from './three/session'
import { dodgeRange } from './movement'
import { Mark } from './course/mark'
import { Meter, direction } from './course/meter'

// Three linked patterns in the room's unobstructed lanes. The last landing
// cuts diagonally back to centre court. Coordinates and radii are in metres.
const gates = [
  [0,0], [0,3.85], [0,0], [0,-3.85],
  [-4,-3.85], [4,-3.85], [0,-3.85], [-4,-3.85],
  [-4,3.85], [4,3.85], [0,3.85], [-3.7,.4],
] as const
const radius = [1.08,1.46,1.11,1.06]
const save = 'pokusf.footwork.1'
const settle = .22
const resultsTime = 10
// With the rear wall limiting the initial camera distance, keep the near
// edge of the first ring just above the high bun and below the course HUD.
const practicePitch = .64
const practicePan = .33
const practiceZoom = 1.145
function loadBest():number[] {
  try {
    const values=JSON.parse(localStorage.getItem(save)??'null')
    if(Array.isArray(values)&&values.length===gates.length&&values.every((v,i)=>
        Number.isFinite(v)&&v>(i?values[i-1]:0)))return values
  } catch { /* Practice works in an isolated browser with storage disabled. */ }
  return []
}

export class Course {
  active=false
  private index=0
  private elapsed=0
  private standing=0
  private centred=0
  private result=0
  private splits:number[]=[]
  private best:number[]=[]
  private meter!:Meter
  private mark!:Mark
  private refresh=0
  private close=false

  constructor(private readonly session:Session) {}
  get finished() {return this.active&&this.result>0}

  start() {
    const s=this.session
    s.stopInput()
    s.paused=false
    s.motion.select('Play')
    s.view.studio=false
    s.view.set('follow',0,true)
    s.view.pitch=practicePitch
    s.view.zoom=practiceZoom
    s.view.pan=practicePan
    this.meter??=new Meter(gates.length)
    this.mark??=new Mark(s.display.scene)
    this.best=loadBest()
    this.splits=[]
    this.index=this.result=this.elapsed=this.standing=this.centred=0
    this.active=true
    this.meter.open(true)
    this.mark.reset()
    this.target()
    this.update(0)
  }

  stop() {
    if(!this.active)return
    this.active=false
    this.meter.open(false)
    this.mark.mesh.visible=false
    // Resume ordinary follow where the player finished. Keep a deliberate
    // change to the lens or elevation and never turn the controls around.
    const v=this.session.view
    if(v.mode==='follow'){
      const {yaw,pitch,zoom,pan}=v
      v.set('follow')
      v.yaw=yaw
      if(pitch!==practicePitch)v.pitch=pitch
      if(zoom!==practiceZoom)v.zoom=zoom
      if(pan!==practicePan)v.pan=pan
    }
  }

  dispose() {
    this.stop()
    this.mark?.dispose()
    this.meter?.dispose()
  }

  private target() {
    const [x,z]=gates[this.index]
    this.mark.setTarget(x,z,radius[this.index%4])
    this.meter.stage(this.index,this.splits,this.best)
    this.standing=this.refresh=0
  }

  private pass() {
    this.splits.push(this.elapsed)
    this.mark.hit()
    this.index++
    this.session.audio.cue(this.index===gates.length?'finish':'step')
    if(this.index<gates.length){
      this.target()
      return
    }
    const first=this.best.length===0
    const faster=first||this.elapsed<this.best[this.index-1]
    this.meter.stage(this.index,this.splits,this.best)
    if(faster){
      this.best=this.splits
      try{localStorage.setItem(save,JSON.stringify(this.best))}catch{ /* Local play only. */ }
    }
    this.meter.time(this.elapsed,true)
    this.meter.finish(first?'첫 완주':faster?'최고 기록 경신':'코스 완주',this.centred)
    this.result=resultsTime
    this.mark.finish(0)
  }

  update(dt:number) {
    if(!this.active)return
    const s=this.session,c=s.controller,yaw=s.view.yaw
    if(c.intro||c.preview||s.reference.active||s.view.studio||s.view.mode==='three'){
      this.stop()
      return
    }
    if(s.paused){
      if(!this.result)this.meter.instruction(false,'코스 일시정지','P','재생하면 기록 측정이 이어집니다')
      this.refresh=0
      return
    }
    if(this.result){
      this.result-=dt
      if(this.mark.mesh.visible)this.mark.finish(resultsTime-this.result)
      if(this.result<=0)this.stop()
      return
    }
    // Count playable simulation time only, starting at the first movement.
    if(this.elapsed>0||c.speed>.01||c.motion==='Dodge')this.elapsed+=dt
    const pos=c.position
    const [x,z]=gates[this.index]
    const kind=this.index%4, r=radius[kind]
    // At rest the staggered stance can put both soles outside a ring whose
    // edge still contains the root. Point to the same support used to score.
    const {left,right}=s.motion.grounding
    const resting=kind===3&&c.speed<.05&&(c.motion==='Idle'||c.motion==='Stop')
    const dx=x-(resting?(left.x+right.x)*.5:pos.x)
    const dz=z-(resting?(left.z+right.z)*.5:pos.z)
    const distance=Math.hypot(dx,dz)
    const inGate=distance<=r
    if(kind===3){
      const planted=resting&&inGate&&Math.min(left.y,right.y)<.009
      this.standing=planted?this.standing+dt:0
      if(this.standing>=settle&&distance<=.36)this.centred++
    }
    if((kind===0&&inGate&&c.motion==='Run'&&c.speed>2.2&&s.motion.input.run)||
       (kind===1&&inGate&&c.motion==='Turn'&&c.phase>.38)||
       (kind===2&&inGate&&c.motion==='Dodge')||this.standing>=settle){
      this.pass()
      if(!this.result)this.update(0)
      return
    }
    const close=kind===2 ? distance<=dodgeRange+.4*r : kind===3 ? distance<=r+Math.min(.28,c.speed*.063) : inGate
    this.mark.update(dt,pos.x,pos.z,close,this.standing/settle)
    this.refresh-=dt
    if(this.refresh>0&&close===this.close&&dt>0)return
    this.refresh=.055
    this.close=close
    const angle=yaw+Math.PI-Math.atan2(dx,dz)
    const towards=direction(angle)
    const m=this.meter
    m.time(this.elapsed)
    const flip=yaw-c.heading
    m.compass(kind===1&&close&&c.speed>1.15?flip:angle,distance)
    if(kind===0){
      m.instruction(close,'달려서 통과','Shift + '+(close?direction(yaw+Math.PI-c.heading):towards),
        this.elapsed?'빛의 원을 달려서 지나가세요':'첫걸음부터 시간 측정　·　Esc 종료')
    } else if(kind===1) {
      if(close&&c.motion==='Turn') m.instruction(true,'급회전 중','','다음 원까지 방향을 유지하세요')
      else if(close&&c.speed>1.15) m.instruction(true,'지금 급회전','Shift + '+direction(flip),'달리던 방향의 반대 키를 누르세요')
      else m.instruction(close,'급회전 준비','Shift + '+(close?direction(yaw+Math.PI-c.heading):towards),
        close?'달리며 원 안에서 반대로 전환하세요':'원을 밟는 순간 반대 방향으로 달리세요')
    } else if(kind===2) {
      m.instruction(close,close?'지금 회피':'회피 준비',close?(inGate?'Space':towards+' + Space'):'Shift + '+towards,
        '회피 동작으로 원을 통과하세요')
    } else {
      m.instruction(close,close?'이동 키 놓기':'정지 준비',close?'':'Shift + '+towards,
        close?'원 안에 발을 딛고 잠시 멈추세요':'원 중심에서 멈추면 정밀 정지 성공')
    }
  }
}
