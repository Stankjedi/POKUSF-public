import 'pretendard/dist/web/variable/pretendardvariable.css'
import '@fontsource-variable/manrope'
import '@fontsource/cormorant-garamond/latin-500-italic.css'
import './studio.css'
import { looks } from '../looks'
import { createDisplay } from './display'
import { createActor, hairstyles, type Hairstyle } from './actor'
import { Session } from './session'
import { controls } from './controls'

const canvas=document.querySelector<HTMLCanvasElement>('#game')!
const cover=document.getElementById('loading')!
const meter=cover.querySelector('progress')!
const message=cover.querySelector('span')!
const query=new URLSearchParams(location.search)
declare global {
  interface Window {
    serin?:Session
    threeReady?:boolean
  }
}
async function launch(){
  const graphics=createDisplay(canvas)
  meter.value=.12
  const actor=await createActor(graphics.residence.obstacles,x=>meter.value=x)
  const session=new Session(actor,graphics)
  const inspect=looks.find(name=>query.get('inspect')===name)
  const requested=query.get('hair') as Hairstyle
  const style=Object.hasOwn(hairstyles,requested)?requested:inspect?'sleek':'high'
  message.textContent='피부와 머릿결에 조명을 맞추고 있습니다'
  meter.value=.81
  await Promise.all([session.style(style),graphics.residence.ready])
  if(inspect)session.inspect(inspect)
  const ui=controls(session,canvas)
  const manual=query.has('qa')&&query.has('manual')
  if(query.has('qa'))window.serin=session
  session.tick(0)
  meter.value=.93
  await graphics.prepare()
  for(let i=0;i<3;i++){
    session.draw()
    await new Promise(requestAnimationFrame)
  }
  meter.value=1
  cover.classList.add('done')
  window.setTimeout(()=>cover.hidden=true,340)
  canvas.focus({preventScroll:true})
  window.threeReady=true
  let last=0
  document.addEventListener('visibilitychange',()=>{last=0;session.stopInput()})
  window.addEventListener('resize',()=>{graphics.resize();ui.layout();session.view.snap()})
  if(!manual)graphics.renderer.setAnimationLoop(now=>{
    if(document.hidden){last=0;return}
    const dt=last?(now-last)*.001:0
    last=now
    session.tick(dt)
    session.draw()
    ui.frame(now,dt)
  })
  window.addEventListener('pagehide',e=>{
    if(e.persisted)return
    graphics.renderer.setAnimationLoop(null)
    session.course.dispose()
    session.audio.dispose()
    graphics.dispose()
  })
}
launch().catch(error=>{
  console.error(error)
  message.textContent='스튜디오를 열지 못했습니다. WebGL 2와 서버 연결을 확인해 주세요.'
  const retry=cover.querySelector('button')!
  retry.hidden=false
  retry.onclick=()=>location.reload()
})
