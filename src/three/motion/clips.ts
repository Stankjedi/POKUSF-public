import { InterpolateDiscrete, type AnimationClip, type KeyframeTrack } from 'three'
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { clipRate, duration, type Motion, type MotionSamples } from '../../movement'

// GLTFLoader gives the six face channels to each drawn primitive as one
// weight track. Resolve their true target names from the loaded geometry.
export function clipSource(clips:readonly AnimationClip[],channels:Map<string,Record<string,number>>){
  const byName=new Map(clips.map(clip=>[clip.name,clip]))
  return (name:Motion,joints:readonly {name:string}[]):MotionSamples=>{
    const clip=byName.get(name)
    if(!clip)throw Error('모션 클립이 없습니다. '+name)
    const frames=Math.round(duration[name]*clipRate)
    const tracks=new Map<string,KeyframeTrack>()
    const facial:Record<string,number[]>={}
    for(const track of clip.tracks){
      if(!track.name.endsWith('.morphTargetInfluences')){
        tracks.set(track.name,track)
        continue
      }
      const owner=track.name.slice(0,track.name.lastIndexOf('.'))
      const labels=channels.get(owner)
      if(!labels)continue
      const sample=reader(track,clip.duration,frames)
      for(const [key,index] of Object.entries(labels)){
        if(facial[key]||index>=track.getValueSize())continue
        facial[key]=Array.from({length:frames+1},(_,i)=>sample(i)[index])
      }
    }
    const root=tracks.get('pelvis.position')
    if(!root)throw Error('골반 위치 트랙이 없습니다. '+name)
    const sample=reader(root,clip.duration,frames)
    const position=Array.from({length:frames+1},(_,i)=>Vector3.FromArray(sample(i)))
    const spins=joints.map(({name:bone})=>{
      const track=tracks.get(bone+'.quaternion')
      if(!track)throw Error('관절 회전 트랙이 없습니다. '+name+' / '+bone)
      const value=reader(track,clip.duration,frames)
      if(track.times.length<=2){
        const a=Quaternion.FromArray(value(0)),b=Quaternion.FromArray(value(frames))
        if(Math.abs(Quaternion.Dot(a,b))>.9999999)return new Array<Quaternion>(frames+1).fill(a)
      }
      return Array.from({length:frames+1},(_,i)=>Quaternion.FromArray(value(i)))
    })
    return {frames,position,spins,facial}
  }
}

// Serin exports STEP and LINEAR tracks. Use quaternion interpolation for
// rotations, and a single scratch result per track during the initial bake.
function reader(track:KeyframeTrack,seconds:number,frames:number){
  const curve=track.getInterpolation()===InterpolateDiscrete
    ? track.InterpolantFactoryMethodDiscrete() : track.InterpolantFactoryMethodLinear()
  return (i:number)=>curve.evaluate(seconds*i/frames)
}
