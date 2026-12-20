import { Soundstage } from '../audio'
import { Course } from '../course'
import type { Look } from '../looks'
import { type Mode, motions } from '../movement'
import type { Actor, Hairstyle } from './actor'
import type { Display } from './display'
import type { Preset } from './residence/finishes'
import { Viewfinder, type View } from './view'

export class Session {
  readonly course:Course
  readonly view:Viewfinder
  paused=false
  speed=1
  elapsed=0
  preset:Preset='neutral'
  readonly keys=new Set<string>()
  private reset=true
  readonly audio=new Soundstage()

  constructor(readonly actor:Actor,readonly display:Display){
    this.view=new Viewfinder(display,actor)
    display.setActor(actor)
    this.course=new Course(this)
    this.motion.select('Play')
  }

  get motion(){return this.actor.motion}
  get controller(){return this.motion.controller}
  get reference(){return this.motion.reference}
  get frame(){
    const c=this.controller
    return c.preview?Math.round(this.lastFrame*c.phase):0
  }
  get lastFrame(){
    const c=this.controller
    return c.mode==='Play'?0:this.motion.motion.clips.get(c.mode)!.frames
  }
  light(p:Preset){
    this.preset=p
    this.display.light(p)
  }
  look(item:Look){
    this.actor.look(item)
    this.reset=true
  }
  async style(item:Hairstyle){
    await this.actor.hairstyle(item)
    this.actor.state.hair=true
    this.reset=true
  }
  frameView(v:View,instant=false){
    if(v==='three'&&this.view.mode!=='three')this.neutral(true)
    if(v==='follow') {this.view.studio=false;this.play()}
    this.view.set(v,0,instant)
  }
  neutral(active:boolean){
    if(active)this.course.stop()
    this.stopInput()
    this.reference.set(active)
    this.paused=false
    this.reset=true
  }
  choose(mode:Mode){
    this.course.stop()
    this.stopInput()
    this.paused=false
    this.motion.select(mode)
    this.reset=true
    this.view.set(mode==='Play'?'follow':['Smile','Gaze','Breathe'].includes(mode)?'face':'body')
  }
  seek(frame:number){
    if(!this.controller.preview)return
    this.paused=true
    this.motion.seekFrame(frame)
    this.reset=false
    this.view.snap()
  }
  advance(direction:1|-1){
    this.paused=true
    this.motion.stepFrame(direction)
    this.reset=false
  }
  pause(){
    if(this.reference.active)this.neutral(false)
    else this.paused=!this.paused
  }
  stopInput(){
    this.keys.clear()
    const input=this.motion.input
    input.forward=input.right=0
    input.evade=input.run=false
  }
  play(){
    const preview=this.controller.preview
    if(this.reference.active)this.neutral(false)
    if(preview)this.controller.takeControl()
    this.paused=false
    if(this.view.mode==='three')this.view.set('body',0,true)
  }
  key(key:string,down:boolean){
    if(down)this.keys.add(key)
    else this.keys.delete(key)
    const move=(k:string)=>+this.keys.has(k)
    if(down&&['KeyW','KeyA','KeyS','KeyD','Space'].includes(key)){
      this.play()
      if(this.view.mode==='face'||this.view.mode==='upper')this.view.set('body',this.view.yaw-this.controller.heading)
    }
    const input=this.motion.input
    input.forward=move('KeyW')-move('KeyS')
    input.right=move('KeyD')-move('KeyA')
    input.run=this.keys.has('ShiftLeft')||this.keys.has('ShiftRight')
    if(down&&key==='Space')input.evade=true
  }
  tick(seconds:number){
    const {keys,actor,view,display}=this
    const delta=Math.min(.1,seconds)
    const dt=this.paused||this.reference.active?0:delta*this.speed
    if(keys.size){
      const held=(k:string)=>+keys.has('Arrow'+k)
      view.yaw+=delta*1.93*(held('Right')-held('Left'))
      view.pitch=Math.max(-1.26,Math.min(1.26,view.pitch+delta*1.1*(held('Up')-held('Down'))))
    }
    this.elapsed+=dt
    actor.measure(dt,view.yaw)
    view.update(delta)
    actor.finish(display.camera.position,dt,view.mode!=='three'&&!view.studio)
    if(this.reset||dt>0)display.residence.update(this.elapsed)
    this.reset=false
    this.course.update(dt)
    this.audio.update(this,dt)
  }
  draw(){
    this.view.draw()
  }
  inspect(look:Look){
    this.look(look)
    this.frameView(innerWidth>innerHeight?'three':'body',true)
    this.neutral(true)
    this.view.studio=true
  }
  get modes():readonly Mode[]{return ['Play',...motions]}
}
