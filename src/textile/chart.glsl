// Reconstruct a cotangent frame in the posed surface. If a UV chart is
// heavily stretched or sheared (e.g. below a sleeve), attenuate only the
// added grain. The second, wider fibre envelope stays in bind-pose metres.
vec2 threadUV=loomUV.xy*loomScale.xy;
vec2 loomDu=dFdx(threadUV),loomDv=dFdy(threadUV);
LoomFrame loomBasis=loomFrame(vPositionW,geometricNormalW,loomScale.z);
vec3 loomT=loomBasis.x*loomDu.x+loomBasis.y*loomDv.x;
vec3 loomB=loomBasis.x*loomDu.y+loomBasis.y*loomDv.y;
float loomU=length(loomT),loomV=length(loomB);
loomT*=1./max(1.e-5,loomU);
loomB*=1./max(1.e-5,loomV);
float loomMetric=smoothstep(.23,.72,min(loomU,loomV))
   *(1.-smoothstep(1.68,3.15,max(loomU,loomV)))
   *(1.-smoothstep(.55,.94,abs(dot(loomT,loomB))));
// Measure the projected pitch along each yarn, so rotating the camera
// in place does not change how much of the weave is resolved.
vec2 loomGrad=loomDu*loomDu+loomDv*loomDv;
float loomFoot=sqrt(max(loomGrad.x,loomGrad.y))*loomScale.w;
vec4 loomField=texture2D(loomMap,threadUV)-.5;
float loomDrift=texture2D(loomMap,loomUV.zw*loomScale.z*vec2(.362,.448)).a-.5;
float loomSlub=.69*loomField.a*loomMetric+(.26+.42*loomSurface.w)*loomDrift;
vec3 loomSlope=(loomT*loomField.x+loomB*loomField.y)*loomMetric;
float loomExposure=loomField.z*loomMetric;
