// Interlaced satin reverses the balance of the two highlights on the
// damask. Round the lobe where the original chart becomes unreliable.
normal=normalW;
diffuseColor.rgb=surfaceAlbedo;
roughnessFactor=clamp(roughnessFactor+loomDelta*(1.-metalnessFactor),.11,.96);
vec3 loomWarp=loomUnit(loomT-normal*dot(loomT,normal));
float loomCross=loomLight.w+.38*loomRaised;
float loomGloss=loomLight.x*(.215+.32*loomRaised+.21*loomFiber+.14*loomThread);
float loomRound=(1.-loomMetric)*loomLight.z;
vec4 loomLobes=vec4(loomGloss*vec2(1.-loomCross,loomCross),
                    5.+4.*roughnessFactor+.36*loomRound,loomLight.z-loomRound);
vec2 loomNap=loomPile*vec2(.013+.28*loomEdge*loomEdge,.24);
vec3 loomReturn=vec3(0.);
