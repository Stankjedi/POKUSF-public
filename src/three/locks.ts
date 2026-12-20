import { Vector3 } from 'three'
import type { HairStyle } from '../fibers/styles'
import type { Look } from '../looks'
import type { Shape } from '../shape'
import type { ThreeMotion } from './motion'

// Distance from the original guides, in mm along the chest normal. Each
// row describes the upper arc, lower rib and tips in one common frame.
const clearance:Record<Look,readonly [number,number,number]>={
  Street:[11,15,10],Daily:[15,28,14],Nocturne:[23,18,12],
  Tide:[19,12,3],Fit:[17,11,3],Mist:[24,19,12],Cotton:[19,12,3],Office:[27,39,27],
}
const ease:Record<Look,readonly [number,number,number]>={
  Street:[1,3,2],Daily:[-2,-4,-2],Nocturne:[-6,6,8],
  Tide:[1,0,0],Fit:[0,0,0],Mist:[0,3,3],Cotton:[1,0,0],Office:[-9,-3,2],
}
const contact=(d:number)=>d<=-.0015?0:d>=.0015?d:(d+.0015)*(d+.0015)/.006

export function fitLocks(motion:ThreeMotion){
  const bones=motion.skeleton.bones
  function bind(name:string){
    const b=bones.find(v=>v.name===name)!
    const inv=b.parent!.matrixWorld.clone().invert()
    const rest=b.position.clone()
    const normal=new Vector3(0,0,1).transformDirection(inv)
    const down=new Vector3(0,-1,0).transformDirection(inv)
    const side=new Vector3(1,0,0).transformDirection(inv)
    return (depth:number,drop=0,shift=0)=>{
      b.position.copy(rest).addScaledVector(normal,depth).addScaledVector(down,drop).addScaledVector(side,shift)
    }
  }
  const front=['l','r'].flatMap(side=>[2,3,4].map(i=>bind('sweep_'+side+'_'+i)))
  const back=Array.from({length:5},(_,i)=>bind('fall_'+(i+1)+'_1'))
  const tails=[2,3,4].flatMap(i=>[3,4].map(j=>bind('fall_'+i+'_'+j)))
  const left=bind('fall_0_2'),right=bind('fall_6_2'),collar=bind('lock_l_2')
  const end=motion.skeleton.getBoneByName('lock_l_2')!
  const shoulder=motion.skeleton.getBoneByName('clavicle_l')!
  const shoulderBind=motion.skeleton.boneInverses[bones.indexOf(shoulder)]
  const local=new Vector3(.070,1.475,.086).applyMatrix4(motion.skeleton.boneInverses[bones.indexOf(end)])
  const marker=new Vector3(.080,1.472,.050).applyMatrix4(shoulderBind)
  const n=new Vector3(0,2,1).transformDirection(shoulderBind)
  const tipPoint=new Vector3(),atShoulder=new Vector3(),normal=new Vector3()
  return (look:Look,style:HairStyle,shape:Shape)=>{
    const {chest,waist,hips}=shape
    const loose=style==='long'||style==='silk'
    const moving=loose&&!motion.reference.active
    const straight=style==='straight'
    const fitted=look==='Tide'||look==='Cotton'||look==='Mist'||look==='Fit'
    const rib=clearance[look],drift=ease[look]
    const full=fitted?.0032*Math.max(0,chest):0
    const standing=loose&&motion.reference.active
    const overlap=loose&&look==='Office'?(moving?.005:.007)*Math.max(0,waist):0
    const pad=standing&&look==='Street'?.002*Math.max(0,-waist):0
    const hem=standing&&look==='Daily'?.0036*Math.max(0,waist):0
    for(let i=0;i<2;i++){
      const p=moving?motion.physics.sweeps[i]:undefined
      const touch=p?contact(.005+Math.min(.015,Math.max(0,.48*p.z))-p.y):0
      // A dodge can briefly roll the inside edge back onto the shirt.
      // Stop applying pressure as soon as the simulated lock swings clear.
      const pressure=p?contact(.0036+.0025*Math.max(0,chest)-p.x):0
      const upper=.016*chest+full+.001*rib[0]+(p?.001*drift[0]:0)+pressure
      const mid=.013*chest+.004*waist+full*.75+.001*rib[1]+.57*touch+(p?.001*drift[1]:0)+overlap+pad
      const tip=.012*waist+.001*rib[2]+touch+(p?.001*drift[2]:0)+overlap+pad+hem
      front[i*3](upper)
      front[i*3+1](mid-upper,moving?.004:0)
      front[i*3+2](tip-mid,moving?.005:0)
    }
    const rear=moving?(look==='Office'||look==='Daily'?.45:look==='Mist'?.75:1):0
    for(let i=0;i<5;i++)back[i](rear*(.008-.002*Math.abs(2-i)))
    // The chiffon train follows the hip slider. Curl just the lower two
    // joints of the long central lengths around it, leaving the nape loose.
    const lift=loose&&look==='Nocturne'?.004+.021*Math.max(0,hips):0
    for(let i=0;i<3;i++){
      const reach=i===0?lift:.6*lift
      tails[i*2](-.39*reach)
      tails[i*2+1](-.61*reach)
    }
    const behind=fitted?-.0035:moving&&look==='Street'?-.0025:0
    left(behind,0,moving?.002:0);right(behind,0,moving?-.0048:0)
    // Turning the head carries the short left temple lock over the collar.
    // Compare its inner edge and the shoulder ridge in the same live frame.
    let raised=look==='Office'&&(loose||straight)?.007:0
    if(moving){
      collar(0)
      end.updateWorldMatrix(true,false)
      shoulder.updateWorldMatrix(true,false)
      tipPoint.copy(local).applyMatrix4(end.matrixWorld)
      atShoulder.copy(marker).applyMatrix4(shoulder.matrixWorld)
      normal.copy(n).transformDirection(shoulder.matrixWorld)
      const pressure=.5*atShoulder.sub(tipPoint).dot(normal)
      const edge=look==='Office'?.013:fitted?.001:-.0025
      raised+=Math.min(.019,contact(pressure+edge-raised))
    }
    collar(raised,-raised)
  }
}
