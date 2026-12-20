import { MathUtils, Vector3 } from 'three'
import { clipDistance } from '../clip'
import type { Display } from './display'
import type { Actor } from './actor'
import { angleDelta, clamp, smooth } from '../movement'

export const views=['face','upper','body','follow','three'] as const
export type View=typeof views[number]
export const captions:Record<View,string>={face:'얼굴',upper:'상반신',body:'전신',follow:'등 뒤',three:'전신 3면'}
const pi=Math.PI
export class Viewfinder{
  mode:View='face'
  yaw=0
  pitch=.012
  pan=0
  zoom=1
  offset=0
  vertical=0
  studio=false
  focus=true
  follow=true
  private rotation=0
  private tilt=.012
  private distance=1
  private shift=0
  private lift=0
  private reach=1
  readonly target=new Vector3()
  private readonly desired=new Vector3()
  private readonly ray=new Vector3()
  private cut=true
  constructor(private display:Display,private actor:Actor){}
  set(view:View,angle=0,instant=false){
    const heading=this.actor.motion.controller.heading
    this.cut=instant||this.mode==='three'||view==='three'
    this.mode=view
    this.yaw=heading+(view==='follow'?pi:angle)
    this.pitch=view==='upper'?.05:view==='follow'?.127:view==='body'?.013:0
    this.pan=0
    this.zoom=1
  }
  angle(deg:number){
    if(this.mode==='three')this.set('body')
    this.yaw=this.actor.motion.controller.heading+deg*pi/180
  }
  drag(dx:number,dy:number,height=false){
    if(this.mode==='three')this.set('body')
    const speed=clamp(4.7/innerWidth,.0029,.008)
    this.yaw-=dx*speed
    if(height)this.pan=clamp(this.pan+dy/innerHeight*this.distance*.49,-1.61,1.18)
    else this.pitch=clamp(this.pitch+dy*speed*.8,-1.26,1.26)
  }
  wheel(amount:number){
    this.zoom=clamp(this.zoom*Math.exp(.0012*amount),this.mode==='face'?.36:.16,3.8)
  }
  update(dt:number){
    const {mode,actor,display}=this
    const {camera}=display
    const d=actor.motion.controller,eye=actor.eye,root=actor.root.position
    const multi=mode==='three'
    const target=this.desired.copy(root)
    const high=actor.state.style==='high'
    const ratio=innerWidth/innerHeight
    const small=innerWidth<=740||ratio<=1
    const full=mode==='body'||multi
    const safeTop=multi&&small?0:small?57:full?30:8
    const safeBottom=small?(this.vertical>0?this.vertical+18:128):full?90:30
    const height=multi&&small?innerHeight/3:innerHeight
    const margin=multi&&small?1:height/Math.max(height*.38,height-safeTop-safeBottom)
    const scaleX=(mode==='upper'?.72:mode==='face'?.53:.4)/ratio
    const aspectScale=Math.max(scaleX,full?margin:this.vertical>0?margin:1)
    if(mode==='face'){
      target.copy(eye)
      target.y-=high?.024:.034
      this.reach=high?1.008:.895
    }else if(mode==='upper'){
      target.lerp(eye,.85);target.y-=.003
      this.reach=high?1.98:1.81
    }else{
      target.y+=mode==='follow'?1.02:high?.927:.907
      this.reach=mode==='follow'?4.72:high?3.95:3.81
    }
    this.reach*=this.zoom*aspectScale
    target.y+=this.pan
    const a=this.cut||!this.follow?1:1-Math.exp(-dt*16)
    const follow=this.cut||!this.follow?1:1-Math.exp(-dt*(mode==='face'?26:19))
    this.target.lerp(target,follow)
    this.tilt+=a*(this.pitch-this.tilt)
    this.distance+=a*(this.reach-this.distance)
    this.shift+=a*(this.offset-this.shift)
    const upward=full||small||this.vertical>0?safeBottom-safeTop:0
    this.lift+=a*(upward-this.lift)
    this.rotation+=angleDelta(this.rotation,this.yaw)*(this.cut?1:1-Math.exp(-dt*27))
    if(multi)this.rotation=d.heading
    camera.aspect=ratio
    camera.fov=mode==='follow'?34:28
    camera.updateProjectionMatrix()
    this.place(this.rotation)
    this.cut=false
  }
  private place(yaw:number){
    const {camera,residence}=this.display
    const sin=Math.sin(this.tilt),cos=Math.cos(this.tilt)
    const ray=this.ray.set(Math.sin(yaw)*cos,sin,Math.cos(yaw)*cos)
    const reach=(this.studio||this.mode==='three')?this.distance:clipDistance(this.target,ray,this.distance,residence.obstacles)
    const distance=Math.max(.266,reach)
    if(distance<this.distance){
      camera.fov=Math.min(80,2*MathUtils.radToDeg(Math.atan(Math.tan(MathUtils.degToRad(camera.fov*.5))*this.distance/distance)))
      camera.updateProjectionMatrix()
    }
    camera.position.copy(this.target).addScaledVector(ray,distance)
    camera.lookAt(this.target)
    camera.updateMatrixWorld()
  }
  draw(){
    const d=this.display,{renderer,camera}=d
    const w=innerWidth,h=innerHeight
    if(this.mode==='three'){
      const portrait=w<h
      const n=portrait?h:w
      renderer.setScissorTest(true)
      for(let i=0;i<3;i++){
        const a=Math.round(n*i/3),b=Math.round(n*(i+1)/3)
        const x=portrait?0:a,y=portrait?h-b:0
        const width=portrait?w:b-a,height=portrait?b-a:h
        camera.clearViewOffset()
        camera.aspect=width/height
        if(!portrait)camera.setViewOffset(width,height,0,this.lift*.5,width,height)
        camera.updateProjectionMatrix()
        const angle=this.rotation+i*Math.PI*.5
        this.place(angle)
        renderer.setScissor(x,y,width,height)
        renderer.setViewport(x,y,width,height)
        d.render(angle,true,0,i===0)
      }
      renderer.setScissorTest(false)
      renderer.setViewport(0,0,w,h)
      this.place(this.rotation)
    }else{
      // Screen-space framing keeps the orbit aligned with the face while
      // a side sheet or a touch tray occupies part of the visible canvas.
      if(Math.abs(this.shift)>.25||Math.abs(this.lift)>.25)
        camera.setViewOffset(w,h,this.shift*.5,this.lift*.5,w,h)
      else if(camera.view?.enabled)camera.clearViewOffset()
      d.render(this.rotation,this.studio,this.focus?1.-smooth(1,2.94,this.distance):0)
    }
  }
  get degrees(){return Math.round(MathUtils.radToDeg(angleDelta(this.actor.motion.controller.heading,this.yaw)))}
  snap(){this.cut=true}
}
