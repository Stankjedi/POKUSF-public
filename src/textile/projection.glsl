// Extreme UV compression on a turned binding would turn one yarn into a
// straight band. Sample its surface in bind-pose metres, then transport the
// gradient with the actual moving geometry. No camera-space projection.
float loomMetric=1.;
vec3 qLoom=loomSite*loomScale.z;
vec3 loomMix=loomAxis*loomAxis;
loomMix*=loomMix;
loomMix/=max(.001,dot(loomMix,vec3(1.)));
vec4 fibreA=texture2D(loomMap,qLoom.yz+vec2(.33,.61))-.5;
vec4 fibreB=texture2D(loomMap,qLoom.zx+vec2(.17,.31))-.5;
vec4 fibreC=texture2D(loomMap,qLoom.xy)-.5;
float loomExposure=dot(loomMix,vec3(fibreA.z,fibreB.z,fibreC.z));
float loomSlub=.64*dot(loomMix,vec3(fibreA.a,fibreB.a,fibreC.a));
vec3 surfaceWeave=vec3(0.,fibreA.xy)*loomMix.x+vec3(fibreB.y,0.,fibreB.x)*loomMix.y+
                  vec3(fibreC.xy,0.)*loomMix.z;
vec3 loomDu=dFdx(qLoom),loomDv=dFdy(qLoom);
float loomFoot=max(length(loomDu),length(loomDv))*loomScale.w;
LoomFrame loomBasis=loomFrame(vPositionW,geometricNormalW,loomScale.z);
vec3 loomT=loomUnit(loomBasis.x*loomDu.y+loomBasis.y*loomDv.y);
vec3 loomSlope=loomBasis.x*dot(loomDu,surfaceWeave)+loomBasis.y*dot(loomDv,surfaceWeave);
loomSlope*=inversesqrt(max(1.,dot(loomSlope,loomSlope)*4.));
