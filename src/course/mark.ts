import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector4, type Scene,
} from 'three'
import vertexShader from './mark.vert.glsl?raw'
import fragmentShader from './mark.frag.glsl?raw'

export class Mark {
  readonly mesh:Mesh<BufferGeometry,ShaderMaterial>
  private readonly goal=new Vector4()
  private readonly pulse=new Vector4(0,0,0,1)
  private readonly runner=new Vector2()
  private readonly params=new Vector4()

  constructor(scene:Scene) {
    // One quad each for route arrows, gate, compass and the last crossing.
    const v:number[]=[],f:number[]=[]
    for(let part=0;part<4;part++){
      const n=part*4
      v.push(-1,-1,part, 1,-1,part, 1,1,part, -1,1,part)
      f.push(n,n+1,n+2,n,n+2,n+3)
    }
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(v,3))
    geometry.setIndex(f)
    const material=new ShaderMaterial({
      name:'Footwork · inlay',vertexShader,fragmentShader,transparent:true,depthWrite:false,side:DoubleSide,
      uniforms:{
        goal:{value:this.goal},runner:{value:this.runner},pulse:{value:this.pulse},params:{value:this.params},
      },
    })
    material.forceSinglePass=true
    const mesh=this.mesh=new Mesh(geometry,material)
    mesh.name='Footwork · projection'
    mesh.frustumCulled=false
    mesh.renderOrder=2
    mesh.visible=false
    mesh.raycast=()=>{}
    scene.add(mesh)
  }
  reset(){
    this.mesh.visible=true
    this.pulse.w=1
    this.params.setScalar(0)
  }
  setTarget(x:number,z:number,r:number) {
    this.goal.set(x,z,r,0)
  }
  hit() {
    this.pulse.copy(this.goal)
    this.pulse.w=0
  }
  finish(age:number) {
    if(age>=1.22){
      this.mesh.visible=false
      return
    }
    this.params.set(this.params.x,1,1,Math.max(0,(age-.48)/.74))
    this.pulse.w=Math.min(1,age*1.75)
  }
  update(dt:number,x:number,z:number,near:boolean,hold:number) {
    this.pulse.w=Math.min(1,this.pulse.w+dt*1.78)
    this.params.x+=dt
    this.params.y+=((near?1:0)-this.params.y)*(1.-Math.exp(-18*dt))
    this.params.z=hold
    this.runner.set(x,z)
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
