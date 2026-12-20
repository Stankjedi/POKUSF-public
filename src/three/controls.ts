import { icon, type Glyph } from '../icons'
import { looks, type Look } from '../looks'
import { type Mode } from '../movement'
import { shapeFields, type Region } from '../shape'
import type { StudyExpression } from '../reference'
import { hairstyles,outfits,type Hairstyle } from './actor'
import type { Session } from './session'
import { captions, views, type View } from './view'
import type { Preset } from './residence/finishes'

const labels:Record<Mode,string>={Play:'직접 조작',Idle:'대기',Breathe:'호흡',Gaze:'시선',Smile:'미소',Walk:'걷기',
  Run:'달리기',Turn:'돌기',Dodge:'회피',Stop:'멈추기',Pose:'포즈',Flourish:'리듬'}
const tabs={look:'스타일링',cube:'체형',move:'모션',sun:'조명과 물리',settings:'설정'}
type Panel=keyof typeof tabs
const regions:Record<Region,string>={shoulders:'어깨',chest:'가슴',waist:'허리',hips:'골반',legs:'다리'}
const moods:Record<Preset,string>={neutral:'자연광',warm:'노을',neon:'야경'}
const cameraIcons:Record<View,Glyph>={face:'face',upper:'camera',body:'figure',follow:'return',three:'cube'}
function button(key:string,value:string,text:string,svg?:Glyph,description?:string){
  return `<button data-act="${key}" data-value="${value}"${description?' title="'+description+'" aria-label="'+description+'"':''}>${svg?icon(svg):''}${text?'<span>'+text+'</span>':''}</button>`
}
const row=(title:string,markup:string)=>`<section><h3>${title}</h3><div class="choices">${markup}</div></section>`
const range=(key:string,title:string,value:number,min=-100,max=100)=>
  `<label><span>${title}</span><output>${value}</output><input type="range" data-key="${key}" min="${min}" max="${max}" value="${value}"></label>`
const toggle=(key:string,label:string)=>`<button class="switch" data-act="toggle" data-value="${key}">${label}<i></i></button>`
const entries=<T extends string>(map:Record<T,string>)=>Object.entries(map) as [T,string][]
const options=<T extends string>(key:string,map:Record<T,string>)=>entries(map).map(([id,text])=>button(key,id,text)).join('')
const ledger=[['W A S D','이동'],['Shift','달리기'],['Space','회피'],['드래그','시점 회전'],['휠','확대 · 축소'],
  ['Shift + 드래그','화면 상하 이동'],['F / V / C','얼굴 · 전신 · 등 뒤'],['B / T','기준 자세 · 3면'],['P','일시정지'],['H','화면 메뉴'],['Esc','복귀']]

export function controls(s:Session,canvas:HTMLCanvasElement){
  const {actor:a,view:v,motion:m,display:d}=s,c=s.controller
  const hud=document.getElementById('hud')!
  const get=<T extends HTMLElement=HTMLElement>(q:string)=>hud.querySelector<T>(q)!
  let panel:Panel|''='',timer=0,stats=false,lastTime=0,count=0,acc=0
  hud.innerHTML=`
    <header><div class="wordmark"><img src="/star.svg" alt=""><div>POKUSF<small>CHARACTER STUDIO</small></div></div>
      <div class="tools glass"><output id="rate" hidden></output>
        ${button('pause','','','pause','일시정지 · P')}${button('panel','settings','','settings','설정과 조작법')}
        ${button('expand','','','expand','전체 화면')}${button('hide','','','hide','메뉴 숨기기 · H')}
      </div></header>
    <nav class="glass rail" aria-label="캐릭터">
      ${entries(tabs).filter(([k])=>k!=='settings').map(([k,n])=>button('panel',k,n,k)).join('')}
    </nav>
    <aside class="glass" hidden><div class="cap"><h2></h2>${button('close','','','close','패널 닫기')}</div><div class="content"></div></aside>
    <div class="angles glass" aria-label="카메라 시점">${views.map(k=>button('view',k,captions[k],cameraIcons[k])).join('')}</div>
    <div class="readout"><b>Serin</b><span></span></div>
    <div class="shortcut">${button('home','','','repeat','시점 초기화 · Home')}<span>드래그로 회전 · 휠로 확대</span></div>
    <div class="directions" hidden><span>정면</span><span>측면</span><span>후면</span></div>
    <div class="notice glass" role="status" hidden></div>`
  const box=get('aside'),content=get('.content'),notice=get('.notice'),rate=get('output')
  const show=(text:string)=>{
    notice.textContent=text;notice.hidden=false
    clearTimeout(timer)
    timer=window.setTimeout(()=>notice.hidden=true,1800)
  }
  function markup(name:Panel){
    if(name==='look'){
      return `<section><h3>의상</h3><div class="looks">${looks.map(look=>`<button data-act="look" data-value="${look}" title="${look==='Cotton'?'코튼 · 맨발':outfits[look]}"><img alt="" src="/looks/${look}.webp"><span>${outfits[look]}</span></button>`).join('')}</div>
      <div id="wash">${toggle('summer','서머 데님')}</div></section>`+
      row('헤어',options('style',hairstyles))+row('머리색',button('tone','ink','흑단')+button('tone','moon','은빛'))+
      toggle('hair','헤어 표시')
    }
    if(name==='cube')return row('검사',button('inspect','Cotton','코튼 · 맨발')+button('inspect','Fit','피팅복'))+
      toggle('neutral','기준 자세')+toggle('studio','단색 배경')+row('표정',options('face',{neutral:'중립',smile:'미소',closed:'눈 감기'}))+
      row('각도',[-90,-45,0,45,90].map(deg=>button('angle',String(deg),deg+'°')).join(''))+
      `<section><h3>체형 조절</h3>${shapeFields.map(id=>range(id,regions[id],Math.round(a.shape[id]*100))).join('')}${button('reset','','체형 초기화','repeat')}</section>`
    if(name==='move')return row('동작',s.modes.map(mode=>button('mode',mode,labels[mode])).join(''))+
      row('재생 속도',[.25,.5,1,1.5].map(n=>button('speed',String(n),n+'×')).join(''))+
      `<div class="timeline"><label>프레임<output></output><input type="range" min="0" step="1" data-key="frame"></label><div class="choices">${button('step','-1','이전')}${button('pause','','재생','play')}${button('step','1','다음')}</div></div>`
    if(name==='sun')return row('조명',options('light',moods))+toggle('focus','인물 배경 흐림')+toggle('studio','단색 배경')+
      `<section><h3>움직임</h3>${toggle('physics','머리카락과 옷자락')}${range('wind','바람',Math.round(m.physics.wind*100),0)}
      ${range('bearing','바람 방향',m.physics.bearing,0,359)}${toggle('elastic','상체와 원단 탄성')}
      ${range('strength','바스트 모핑',Math.round(a.figure.bustStrength*100),0)}</section>`
    return `<div class="spec"><strong>Cinematic</strong><span>${d.size.x} × ${d.size.y}</span></div>`+
      toggle('follow','부드러운 카메라 추적')+toggle('stats','프레임 정보')+
      `<section><h3>조작법</h3>${ledger.map(([key,action])=>`<div class="key"><span>${action}</span><kbd>${key}</kbd></div>`).join('')}</section>`
  }

  const close=()=>open('')
  function layout(){
    const small=matchMedia('(max-width: 740px), (max-aspect-ratio: 1/1)').matches
    v.offset=panel&&!small?box.offsetWidth+20:0
    v.vertical=panel&&small?box.offsetHeight+35:0
    hud.classList.toggle('compact',small)
  }
  function open(name:Panel|''){
    panel=name
    box.hidden=!panel
    if(panel){
      get('h2').textContent=tabs[panel]
      content.innerHTML=markup(panel)
      content.scrollTop=0
    }else content.replaceChildren()
    hud.classList.toggle('open',!!panel)
    sync()
    layout()
  }
  function track(){
    if(panel!=='move')return
    const timeline=get('.timeline')
    timeline.hidden=!c.preview
    if(!c.preview)return
    const f=get<HTMLInputElement>('[data-key=frame]')
    const frame=String(s.frame),end=String(s.lastFrame)
    if(f.max!==end)f.max=end
    if(f.value!==frame)f.value=frame
    const out=get('.timeline output')
    const caption=frame+' / '+end
    if(out.textContent!==caption)out.textContent=caption
  }
  function sync(){
    const paused=s.paused||s.reference.active
    const state:Record<string,string>={panel,look:a.state.look,style:a.state.style,view:v.mode,
      mode:c.mode,face:s.reference.active?s.reference.expression:'',light:s.preset,
      tone:a.state.silver?'moon':'ink',speed:String(s.speed),angle:String(v.degrees)}
    const flags:Record<string,boolean>={neutral:s.reference.active,studio:v.studio,hair:a.state.hair,physics:m.physics.enabled,
      follow:v.follow,focus:v.focus,summer:a.state.summer,elastic:a.state.elastic,stats}
    for(const b of hud.querySelectorAll<HTMLButtonElement>('[data-act]')){
      const k=b.dataset.act!,val=b.dataset.value!
      if(k==='toggle'||state[k]!==undefined)b.setAttribute('aria-pressed',String(k==='toggle'?flags[val]:state[k]===val))
      if(k==='pause'){
        const text=paused?'재생':'일시정지'
        b.title=text+' · P'
        b.setAttribute('aria-label',b.title)
        b.innerHTML=icon(paused?'play':'pause')+(b.closest('aside')?text:'')
      }
    }
    rate.hidden=!stats
    if(panel==='look')get('#wash').hidden=a.state.look!=='Street'
    const multi=v.mode==='three'
    get('.directions').hidden=!multi
    hud.classList.toggle('multi',multi)
    get('.readout span').textContent=outfits[a.state.look]+'　/　'+(s.reference.active?'기준 자세':labels[c.mode])
    track()
  }
  function choose(mode:Mode){
    s.choose(mode)
    v.studio=false
  }
  async function act(k:string,value:string){
    if(k==='panel')open(panel===value?'':value as Panel)
    if(k==='close')close()
    if(k==='view'){s.frameView(value as View);if(value==='three'||value==='follow')close()}
    if(k==='mode')choose(value as Mode)
    if(k==='look'){
      s.look(value as Look)
      if(v.mode==='face')s.frameView('body')
    }
    if(k==='inspect'){s.inspect(value as Look);await s.style('sleek');close()}
    if(k==='face'){
      s.reference.compare(value as StudyExpression)
      s.frameView('face')
    }
    if(k==='style'){
      const active=get<HTMLButtonElement>('[data-act="style"][data-value="'+value+'"]')
      active?.setAttribute('aria-busy','true')
      try{await s.style(value as Hairstyle)}finally{active?.removeAttribute('aria-busy')}
      if(v.mode==='body')s.frameView('face')
    }
    if(k==='angle')v.angle(Number(value))
    if(k==='light')s.light(value as Preset)
    if(k==='tone')a.state.silver=value==='moon'
    if(k==='reset'){
      for(const field of shapeFields)a.adjust(field,0)
      open('cube')
    }
    if(k==='hide')hud.hidden=!hud.hidden
    if(k==='step')s.advance(value==='-1'?-1:1)
    if(k==='speed')s.speed=Number(value)
    if(k==='pause')s.pause()
    if(k==='home')s.frameView(v.mode)
    if(k==='expand'){
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }
    if(k==='toggle'){
      if(value==='neutral')s.neutral(!s.reference.active)
      if(value==='studio')v.studio=!v.studio
      if(value==='physics')m.physics.enabled=!m.physics.enabled
      if(value==='elastic')a.state.elastic=!a.state.elastic
      if(value==='hair')a.state.hair=!a.state.hair
      if(value==='summer')a.summer(!a.state.summer)
      if(value==='focus')v.focus=!v.focus
      if(value==='follow')v.follow=!v.follow
      if(value==='stats')stats=!stats
    }
    sync();layout()
  }
  hud.addEventListener('click',e=>{
    const el=(e.target as HTMLElement).closest<HTMLButtonElement>('button')
    if(!el)return
    if(e.detail)canvas.focus({preventScroll:true})
    void act(el.dataset.act!,el.dataset.value??'').catch(err=>{console.error(err);show('선택을 적용할 수 없습니다.')})
  })
  hud.addEventListener('input',e=>{
    const r=e.target as HTMLInputElement,key=r.dataset.key!,n=r.valueAsNumber
    if(key==='frame'){s.seek(n);sync();return}
    r.parentElement!.querySelector('output')!.textContent=String(n)
    if(key==='wind')m.physics.wind=n/100
    else if(key==='bearing')m.physics.bearing=n
    else if(key==='strength')a.figure.bustStrength=n/100
    else a.adjust(key as Region,n/100)
  })
  const held=new Set(['KeyA','KeyD','KeyW','KeyS','Space','ShiftLeft','ShiftRight','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'])
  const shortcuts:Record<string,()=>void>={
    KeyG:()=>{if(s.course.active&&!s.course.finished)s.course.stop();else{close();s.course.start()}},
    KeyF:()=>s.frameView('face'),KeyV:()=>s.frameView('body'),KeyC:()=>s.frameView('follow'),
    KeyB:()=>s.neutral(!s.reference.active),KeyM:()=>open(panel==='move'?'':'move'),
    KeyT:()=>{s.frameView(v.mode==='three'?'body':'three');close()},
    KeyP:()=>s.pause(),Period:()=>s.advance(1),KeyH:()=>hud.hidden=!hud.hidden,
    KeyR:()=>choose('Idle'),KeyN:()=>{s.reference.compare('neutral');s.frameView('face')},
    Slash:()=>open(panel==='settings'?'':'settings'),Comma:()=>open(panel==='settings'?'':'settings'),
    Digit1:()=>s.light('neutral'),Digit2:()=>s.light('warm'),Digit3:()=>s.light('neon'),
    Home:()=>s.frameView(v.mode),Minus:()=>v.wheel(100),Equal:()=>v.wheel(-100),
    Escape:()=>{
      if(hud.hidden)hud.hidden=false
      else if(panel)close()
      else if(s.course.active)s.course.stop()
      else if(s.reference.active||v.studio||v.mode==='three'){s.neutral(false);v.studio=false;s.frameView('body')}
      else if(s.paused)s.paused=false
      else if(c.preview)s.play()
    },
  }
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return
    if(e.target instanceof HTMLInputElement&&e.code!=='Escape')return
    if(e.target instanceof HTMLButtonElement&&e.code==='Space')return
    if(held.has(e.code)){
      e.preventDefault()
      if(!e.repeat){s.key(e.code,true);sync()}
    }else if(shortcuts[e.code]){
      e.preventDefault()
      if(!e.repeat){shortcuts[e.code]();sync()}
    }
  })
  window.addEventListener('keyup',e=>{if(held.has(e.code))s.key(e.code,false)})
  window.addEventListener('blur',()=>s.stopInput())
  let travel=0
  const points=new Map<number,[number,number]>()
  const span=()=>{const [p,q]=Array.from(points.values());return Math.hypot(p[0]-q[0],p[1]-q[1])}
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0&&e.button!==2)return
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId,[e.clientX,e.clientY]);travel=points.size>1?100:0
  })
  canvas.addEventListener('pointermove',e=>{
    const p=points.get(e.pointerId)
    if(!p)return
    const dx=e.clientX-p[0],dy=e.clientY-p[1]
    travel+=Math.abs(dx)+Math.abs(dy)
    const pinch=points.size===2?span():0
    p[0]=e.clientX;p[1]=e.clientY
    if(pinch)v.wheel(Math.log(pinch/Math.max(1,span()))*810)
    else v.drag(dx,dy,e.shiftKey||e.buttons===2)
  })
  const release=(e:PointerEvent)=>{
    if(points.delete(e.pointerId)&&travel<5&&hud.hidden)hud.hidden=false
    sync()
  }
  canvas.addEventListener('pointerup',release)
  canvas.addEventListener('pointercancel',release)
  canvas.addEventListener('lostpointercapture',e=>points.delete(e.pointerId))
  canvas.addEventListener('contextmenu',e=>e.preventDefault())
  canvas.addEventListener('wheel',e=>{e.preventDefault();v.wheel(e.deltaY*(e.deltaMode===1?15:1))},{passive:false})
  new ResizeObserver(layout).observe(box)
  hud.hidden=false
  sync();layout()
  return {layout,frame(now:number,dt:number){
    if(hud.hidden)return
    if(panel==='move'&&!s.paused)track()
    if(!stats||!dt)return
    count++;acc+=dt
    if(now-lastTime>320){
      rate.textContent=Math.round(count/acc)+' FPS　'+(1000*acc/count).toFixed(1)+' ms'
      count=acc=0;lastTime=now
    }
  }}
}
