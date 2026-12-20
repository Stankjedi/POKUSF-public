import {MathUtils} from 'three'

const {smoothstep}=MathUtils

// Comb the shallow centre part into the rounded ridge of the forehead.
// The front of the fringe previously emerged from one narrow point.
// Distribute its roots per ribbon, keeping the bangs at the brow and
// every free end in the same place. Run only when building a guide atlas.
export function combPart(points:ArrayLike<number>,uv:ArrayLike<number>,straight:boolean){
  const dst=new Float32Array(points)
  let sweep=0
  for(let i=0,j=0;i<dst.length;i+=3,j+=2){
    if(!i||uv[j+1]<uv[j-1])sweep=points[i+2]>.095&&points[i+1]<1.738?Math.sin(61.97*i+3):0
    const x=dst[i],y=dst[i+1],z=dst[i+2]
    if(y<1.674||z<.017||z>.173||Math.abs(x)>.053)continue
    const front=smoothstep(z,.066,.116)
    const crest=straight?smoothstep(z,.064,.122):smoothstep(z,.017,.049)
    const lane=(x+.0008-.0014*Math.sin(85*z)) / (.014+.006*front)
    const w=Math.exp(-lane*lane)*smoothstep(y,1.692,1.722)*crest*(1-smoothstep(z,.123,.163))
    dst[i+1]+=w*(straight?.0045:.0025+.0053*front)
    dst[i+2]+=w*.0019*front
    const branch=smoothstep(z,.077,.118)*(1-smoothstep(z,.131,.173))*smoothstep(y,1.674,1.715)
    const bend=(-.0008+.004*sweep)*branch*(1-smoothstep(Math.abs(x),.005,.037))
    dst[i]+=bend
    dst[i+1]+=Math.abs(bend)*.13
  }
  return dst
}
