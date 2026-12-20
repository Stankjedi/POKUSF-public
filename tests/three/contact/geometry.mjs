// The hierarchy is built once in sculpt space and refitted to the exact
// deformed vertices at each tick. Boxes only reject disjoint surfaces.
import assert from 'node:assert/strict'

export class Tree {
  constructor(faces,index,xyz){
    assert(faces.length,'Missing contact region')
    const ids=Uint32Array.from(faces), nodes=[], leaves=[]
    const center=new Float64Array(index.length)
    for(const id of ids){
      const t=id*3,i=index[t],j=index[t+1],k=index[t+2]
      for(let n=0;n<3;n++)center[t+n]=(xyz[i+n]+xyz[j+n]+xyz[k+n])/3
    }
    function partition(start,end){
      const pos=nodes.length
      const node={start,end,right:0,from:0,to:0}
      nodes.push(node)
      if(end-start<=48){
        const refs=new Set()
        for(let i=start;i<end;i++){
          const t=ids[i]*3
          refs.add(index[t]);refs.add(index[t+1]);refs.add(index[t+2])
        }
        node.from=leaves.length
        for(const id of refs)leaves.push(id)
        node.to=leaves.length
        return
      }
      let axis=0,span=-1
      for(let n=0;n<3;n++){
        let lo=Infinity,hi=-Infinity
        for(let i=start;i<end;i++){
          const v=center[ids[i]*3+n]
          if(v<lo)lo=v
          if(v>hi)hi=v
        }
        if(hi-lo>span){axis=n;span=hi-lo}
      }
      // Median split, independent of triangle size and tessellation density.
      const half=(start+end)>>>1
      let a=start,b=end-1
      while(a<b){
        let i=a,j=b
        const mid=center[ids[(a+b)>>>1]*3+axis]
        while(i<=j){
          while(center[ids[i]*3+axis]<mid)i++
          while(center[ids[j]*3+axis]>mid)j--
          if(i<=j){const t=ids[i];ids[i++]=ids[j];ids[j--]=t}
        }
        if(half<=j)b=j
        else if(half>=i)a=i
        else break
      }
      partition(start,half)
      node.right=nodes.length
      partition(half,end)
    }
    partition(0,ids.length)
    this.id=ids
    this.right=Uint32Array.from(nodes,n=>n.right)
    this.start=Uint32Array.from(nodes,n=>n.start)
    this.end=Uint32Array.from(nodes,n=>n.end)
    this.from=Uint32Array.from(nodes,n=>n.from)
    this.to=Uint32Array.from(nodes,n=>n.to)
    this.ref=Uint32Array.from(leaves)
    this.box=new Float64Array(nodes.length*6)
  }

  refit(p){
    const {right,box,ref,from,to}=this
    for(let n=right.length-1;n>=0;n--){
      const i=n*6,r=right[n]*6
      if(r){
        box[i]=Math.min(box[i+6],box[r])
        box[i+1]=Math.min(box[i+7],box[r+1])
        box[i+2]=Math.min(box[i+8],box[r+2])
        box[i+3]=Math.max(box[i+9],box[r+3])
        box[i+4]=Math.max(box[i+10],box[r+4])
        box[i+5]=Math.max(box[i+11],box[r+5])
      }else{
        let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity
        const last=to[n]
        for(let k=from[n];k<last;k++){
          const t=ref[k],x=p[t],y=p[t+1],z=p[t+2]
          lx=Math.min(lx,x);ly=Math.min(ly,y);lz=Math.min(lz,z)
          hx=Math.max(hx,x);hy=Math.max(hy,y);hz=Math.max(hz,z)
        }
        box[i]=lx;box[i+1]=ly;box[i+2]=lz;box[i+3]=hx;box[i+4]=hy;box[i+5]=hz
      }
    }
  }
}

// Project each plane cut onto the dominant axis of the intersection line.
// A single tangent or coplanar overlap does not constitute a crossing.
function cut(p,u,v,w,d,e,f,k,out){
  let i=u,j=v,l=w,a=d,b=e,c=f
  if((d>0)===(e>0)){i=w;j=u;l=v;a=f;b=d;c=e}
  else if((d>0)===(f>0)){i=v;j=w;l=u;a=e;b=f;c=d}
  const x=p[i+k]
  const s=a/(a-b),t=a/(a-c)
  const m=x+(p[j+k]-x)*s,n=x+(p[l+k]-x)*t
  out[0]=Math.min(m,n);out[1]=Math.max(m,n)
  out[2]=i;out[3]=j;out[4]=s;out[5]=m
}
const ca=new Float64Array(6),cb=new Float64Array(6)

export function crossing(p,i,a,b,out){
  const ta=a*3,tb=b*3
  const u=i[ta],v=i[ta+1],w=i[ta+2],q=i[tb],r=i[tb+1],s=i[tb+2]
  // Shared edges within the same stitched surface are not crossings.
  if(Number(u===q||u===r||u===s)+Number(v===q||v===r||v===s)+Number(w===q||w===r||w===s)>=2)return 0
  const ax=p[u],ay=p[u+1],az=p[u+2],bx=p[q],by=p[q+1],bz=p[q+2]
  const ux=p[v]-ax,uy=p[v+1]-ay,uz=p[v+2]-az
  const vx=p[w]-ax,vy=p[w+1]-ay,vz=p[w+2]-az
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx
  const dx=bx-ax,dy=by-ay,dz=bz-az
  const d=nx*dx+ny*dy+nz*dz
  const e=nx*(p[r]-ax)+ny*(p[r+1]-ay)+nz*(p[r+2]-az)
  const f=nx*(p[s]-ax)+ny*(p[s+1]-ay)+nz*(p[s+2]-az)
  if(Math.min(d,e,f)>=0||Math.max(d,e,f)<=0)return 0
  const qx=p[r]-bx,qy=p[r+1]-by,qz=p[r+2]-bz
  const rx=p[s]-bx,ry=p[s+1]-by,rz=p[s+2]-bz
  const mx=qy*rz-qz*ry,my=qz*rx-qx*rz,mz=qx*ry-qy*rx
  const h=-mx*dx-my*dy-mz*dz
  const j=mx*(p[v]-bx)+my*(p[v+1]-by)+mz*(p[v+2]-bz)
  const l=mx*(p[w]-bx)+my*(p[w+1]-by)+mz*(p[w+2]-bz)
  if(Math.min(h,j,l)>=0||Math.max(h,j,l)<=0)return 0
  const x=ny*mz-nz*my,y=nz*mx-nx*mz,z=nx*my-ny*mx
  const len=Math.sqrt(x*x+y*y+z*z)
  if(len<=1e-24)return 0
  const k=Math.abs(x)>=Math.abs(y)&&Math.abs(x)>=Math.abs(z)?0:Math.abs(y)>=Math.abs(z)?1:2
  const axis=k===0?x:k===1?y:z
  cut(p,u,v,w,h,j,l,k,ca);cut(p,q,r,s,d,e,f,k,cb)
  const lo=Math.max(ca[0],cb[0]),hi=Math.min(ca[1],cb[1])
  const length=(hi-lo)*len/Math.abs(axis)
  if(length<=1e-6)return 0
  const first=ca[2],next=ca[3],t=ca[4],shift=((lo+hi)*.5-ca[5])/axis
  out[0]=p[first]+(p[next]-p[first])*t+x*shift
  out[1]=p[first+1]+(p[next+1]-p[first+1])*t+y*shift
  out[2]=p[first+2]+(p[next+2]-p[first+2])*t+z*shift
  return length*1000
}

function overlap(a,i,b,j){
  return a[i]<=b[j+3]&&a[i+3]>=b[j]&&a[i+1]<=b[j+4]&&a[i+4]>=b[j+1]&&
         a[i+2]<=b[j+5]&&a[i+5]>=b[j+2]
}

export class Search {
  constructor(index,xyz){
    this.index=index
    this.xyz=xyz
    this.box=new Float64Array(index.length*2)
    this.tick=new Int32Array(index.length/3).fill(-1)
    this.stack=new Uint32Array(256)
    this.point=new Float64Array(3)
  }
  bounds(face,frame){
    if(this.tick[face]===frame)return
    this.tick[face]=frame
    const {index:i,xyz:p,box:b}=this
    const f=face*3,a=i[f],c=i[f+1],d=i[f+2],o=f*2
    for(let k=0;k<3;k++){
      const x=p[a+k],y=p[c+k],z=p[d+k]
      b[o+k]=Math.min(x,y,z)
      b[o+k+3]=Math.max(x,y,z)
    }
  }
  intersect(A,B,frame,save){
    const {stack,box,index,xyz,point}=this
    let top=2
    stack[0]=stack[1]=0
    while(top){
      const b=stack[--top],a=stack[--top]
      if(!overlap(A.box,a*6,B.box,b*6))continue
      const r=A.right[a],s=B.right[b]
      if(r||s){
        if(r&&(!s||A.end[a]-A.start[a]>B.end[b]-B.start[b])){
          stack[top++]=r;stack[top++]=b
          stack[top++]=a+1;stack[top++]=b
        }else{
          stack[top++]=a;stack[top++]=s
          stack[top++]=a;stack[top++]=b+1
        }
        continue
      }
      for(let j=A.start[a];j<A.end[a];j++){
        const u=A.id[j]
        this.bounds(u,frame)
        if(!overlap(box,u*6,B.box,b*6))continue
        for(let k=B.start[b];k<B.end[b];k++){
          const v=B.id[k]
          this.bounds(v,frame)
          if(!overlap(box,u*6,box,v*6))continue
          const length=crossing(xyz,index,u,v,point)
          if(length)save(u,v,length,point)
        }
      }
    }
  }
}
