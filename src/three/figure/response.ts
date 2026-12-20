// Bind coordinates and skin influences for a single GLTFLoader panel.
export interface FitMesh {
  name:string
  minY:number
  maxY:number
  maxZ:number
  joints:ArrayLike<number>
  weights:ArrayLike<number>
}

// Write Three.js relative targets directly. Untouched vertices stay zero.
// Round the destination to its float32 surface before taking the difference
// so adjoining panels land at exactly the same coordinates as the fitted mesh.
export class Correction {
  readonly p:Float32Array
  readonly n:Float32Array
  constructor(readonly name:string,size:number){
    this.p=new Float32Array(size)
    this.n=new Float32Array(size)
  }
  move(i:number,base:Float32Array,x:number,y:number,z:number){
    this.p[i]=Math.fround(base[i]+x)-base[i]
    this.p[i+1]=Math.fround(base[i+1]+y)-base[i+1]
    this.p[i+2]=Math.fround(base[i+2]+z)-base[i+2]
  }
  orient(i:number,base:Float32Array,x:number,y:number,z:number){
    const inv=1/Math.sqrt(x*x+y*y+z*z)
    this.n[i]=Math.fround(x*inv)-base[i]
    this.n[i+1]=Math.fround(y*inv)-base[i+1]
    this.n[i+2]=Math.fround(z*inv)-base[i+2]
  }
}
