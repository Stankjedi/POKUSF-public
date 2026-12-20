// Run with node tests/three/contact/tests.mjs. The reference path uses
// Three's independent ray/triangle test, without the refitted hierarchy.
import assert from 'node:assert/strict'
import {Ray,Vector3} from 'three'
import {Tree,Search,crossing} from './geometry.mjs'

const witness=new Float64Array(3), tri=Uint32Array.of(0,3,6,9,12,15)
const floor=[0,0,0,1,0,0,0,1,0], vertical=[.2,.1,-1,.2,.1,1,.2,.9,0]
assert(Math.abs(crossing([...floor,...vertical],tri,0,1,witness)-700)<1e-8)
assert.equal(crossing([...floor,...floor],tri,0,1,witness),0)
assert.equal(crossing([...floor,0,0,0,1,0,1,0,1,1],tri,0,1,witness),0)
assert.equal(crossing([...floor,.5,0,-1,.5,0,1,.5,1e-7,0],tri,0,1,witness),0)
assert.equal(crossing([...floor,...vertical],Uint32Array.of(0,3,6,3,6,12),0,1,witness),0)

function reference(p,i,j){
  const found=[]
  const corners=t=>[0,1,2].map(n=>new Vector3().fromArray(p,9*t+3*n))
  function edges(a,b){
    for(let k=0;k<3;k++){
      const edge=a[(k+1)%3].clone().sub(a[k])
      const max=edge.length()
      const hit=new Ray(a[k],edge.normalize()).intersectTriangle(...b,false,new Vector3())
      if(hit&&hit.distanceTo(a[k])<max)found.push(hit)
    }
  }
  const a=corners(i),b=corners(j)
  edges(a,b);edges(b,a)
  if(found.length!==2)return
  const length=found[0].distanceTo(found[1])*1000
  if(length>.001)return {length,mid:found[0].lerp(found[1],.5)}
}

let seed=19117
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32-.5)
const n=100,ids=Array.from({length:n},(_,i)=>i)
const xyz=Float64Array.from({length:n*18},random)
const indices=Uint32Array.from({length:n*6},(_,i)=>3*i)
const left=new Tree(ids,indices,xyz),right=new Tree(ids.map(i=>i+n),indices,xyz)
const search=new Search(indices,xyz)
let count=0
for(let tick=0;tick<6;tick++){
  for(let k=0;k<xyz.length;k++)xyz[k]=random()
  left.refit(xyz);right.refit(xyz)
  const expected=new Map()
  for(let i=0;i<n;i++)for(let j=n;j<2*n;j++){
    const target=reference(xyz,i,j)
    if(target)expected.set(i+','+j,target)
  }
  search.intersect(left,right,tick,(i,j,length,point)=>{
    const key=i+','+j,hit=expected.get(key)
    assert(hit,'Unconfirmed triangle pair '+key)
    assert(Math.abs(hit.length-length)<1e-7,'Line mismatch')
    assert(hit.mid.distanceTo(new Vector3().fromArray(point))<1e-9,'Point mismatch')
    expected.delete(key)
    count++
  })
  assert.equal(expected.size,0,'Missed triangle pairs')
}
console.log('Verified',count,'crossings among',6*n*n,'pairs and 5 boundary cases')
