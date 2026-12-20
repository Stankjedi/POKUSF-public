import './meter.css'

const set=(node:Element,s:string)=>{if(node.textContent!==s)node.textContent=s}
const count=(n:number)=>String(n).padStart(2,'0')
const seconds=(n:number)=>n.toFixed(2)+'초'
const keys=['W','W + D','D','S + D','S','S + A','A','W + A']
export function direction(angle:number) {
  return keys[(Math.round(angle*4/Math.PI)%8+8)%8]
}

export class Meter {
  private root=document.createElement('div')
  private node=(s:string)=>this.root.querySelector<HTMLElement>(s)!
  private marker:HTMLElement
  private heading:HTMLElement
  private range:HTMLElement
  private split:HTMLElement
  private clock:HTMLElement
  private guide:HTMLElement
  private hint:HTMLElement
  private label:HTMLElement
  private bars:NodeListOf<HTMLElement>
  private previous=NaN
  private clockTick=-1
  constructor(private stages:number){
    const root=this.root
    root.id='footwork'
    root.setAttribute('role','group')
    root.setAttribute('aria-label','풋워크 코스')
    root.innerHTML=`
      <div class="fw-compass">
        <svg viewBox="0 0 52 52" fill="none" aria-hidden="true">
          <circle cx="26" cy="26" r="23.4" stroke="currentColor" stroke-opacity=".37"/>
          <path d="M26 1v6m0 38v6M1 26h6m38 0h6" stroke="currentColor"/>
          <circle cx="26" cy="26" r="19.5" stroke="currentColor" stroke-opacity=".52" stroke-dasharray="1 5.126"/>
          <g class="fw-hand" style="transform-origin:26px 26px">
            <path d="M26 8L35 34 26 29 17 34Z" fill="currentColor"/>
            <path d="M26 8L26 29 17 34Z" fill="#142332" fill-opacity=".33"/>
            <path d="M26 33L29 38 26 41 23 38Z" fill="#f4e8c7"/>
          </g>
        </svg>
        <span></span>
      </div>
      <div>
        <div class="fw-caption"><span class="fw-heading"></span><span class="fw-split"></span><time role="timer" aria-label="경과 시간"></time></div>
        <div role="status" aria-live="polite" aria-atomic="true">
          <div class="fw-main"><strong class="fw-label"></strong><span class="fw-input"></span></div>
          <div class="fw-guide"></div>
        </div>
      </div>
      <div class="fw-meter" aria-hidden="true">${'<i></i>'.repeat(stages)}</div>`
    this.heading=this.node('.fw-heading')
    this.marker=this.node('.fw-hand')
    this.range=this.node('.fw-compass span')
    this.split=this.node('.fw-split')
    this.clock=this.node('time')
    this.label=this.node('.fw-label')
    this.hint=this.node('.fw-input')
    this.guide=this.node('.fw-guide')
    this.bars=root.querySelectorAll('.fw-meter i')
    const slot=document.getElementById('course-slot')??document.getElementById('hud')
    if(!slot)throw Error('풋워크 표시 영역이 없습니다.')
    slot.append(root)
  }
  open(visible:boolean){
    this.root.hidden=!visible
    this.clockTick=-1
    this.previous=NaN
  }
  stage(index:number,splits:number[],best:number[]) {
    set(this.heading,'풋워크　'+count(Math.min(index+1,this.stages))+' / '+this.stages)
    const delta=index&&best.length ? splits[index-1]-best[index-1] : 0
    this.split.toggleAttribute('data-up',delta<0)
    set(this.split, best.length ? (!index?
      '최고 '+seconds(best[this.stages-1]):(delta>0?'+':'')+seconds(delta)):'')
    this.bars.forEach((bar,i)=>bar.className=i<index?'fw-clear':i===index?'fw-current':'')
  }
  time(value:number,end=false) {
    const tick=Math.floor(value*10)
    if(this.clockTick===tick&&!end)return
    this.clockTick=tick
    set(this.clock,end?seconds(value):value.toFixed(1)+'초')
  }
  compass(radians:number,distance:number) {
    const angle=Math.round(180/Math.PI*radians)
    if(angle!==this.previous){
      this.marker.style.transform='rotate('+angle+'deg)'
      this.previous=angle
    }
    set(this.range,distance.toFixed(1)+' m')
  }
  instruction(ready:boolean,task:string,keys:string,tip:string) {
    if(ready!==this.root.hasAttribute('data-ready'))this.root.toggleAttribute('data-ready',ready)
    set(this.label,task)
    set(this.hint,keys)
    set(this.guide,tip)
  }
  finish(label:string,centred:number) {
    this.compass(0,0)
    set(this.range,'완주')
    this.instruction(true,label,'정밀 정지 '+centred+' / '+(this.stages/4),'G 재도전　·　Esc 마치기')
  }
  dispose(){this.root.remove()}
}
