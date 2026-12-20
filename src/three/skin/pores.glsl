// Additional epidermal detail is defined in millimetres on the undeformed
// head. Keep the projected pore area continuous when zooming or turning.
float epidermalAdjustment = 0.;

vec3 poreCell(vec2 p) {
    vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
    a+=dot(a,a.yzx+31.32);
    return fract((a.xxy+a.yzz)*a.zyx);
}

float skinIsland(vec2 p) {
    vec2 g=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(poreCell(g).z,poreCell(g+vec2(1.,0.)).z,f.x),
               mix(poreCell(g+vec2(0.,1.)).z,poreCell(g+vec2(1.)).z,f.x),f.y)-.5;
}

vec3 skinSlope(vec3 site, vec3 N, vec3 normalSample, vec3 viewPos, vec3 controls,
               out vec4 variation,out vec2 skinChart) {
    vec2 uv=vec2(atan(site.x,max(1.,site.z-25.))*96.,site.y-1600.);
    uv=mat2(.993,-.118,.118,.993)*uv;
    skinChart=uv;
    vec2 sx=dFdx(uv),sy=dFdy(uv);
    vec3 dx=dFdx(viewPos)*1000.,dy=dFdy(viewPos)*1000.;
    vec3 crossX=cross(dy,N),crossY=cross(N,dx);
    float det=dot(dx,crossX);
    float foot=max(dot(sx,sx),dot(sy,sy));
    float fade=1.-smoothstep(.07,.425,foot);
    float T=controls.x, fold=controls.y, exposed=controls.z;
    float islands=skinIsland(uv*.164+vec2(11.19,14.91));
    float mid=skinIsland(uv*.783+islands*vec2(.43,.61))*(1.-smoothstep(.26,2.07,foot));
    vec2 grid=vec2(1.71,1.56);
    vec2 p=uv*grid+vec2(.21,.27)*mid;
    vec3 seed=poreCell(floor(p));
    vec2 cell=fract(p)-.5;
    vec2 q=(cell-(seed.xy-.5)*.52)/grid;
    float sigma=.047+.039*seed.z+.012*T;
    float variance=sigma*sigma;
    float filtered=variance+.0833*foot;
    float hole=exp(-.5*dot(q,q)/filtered)*variance/filtered;
    hole*=fade*(.47+.66*seed.z)*(1.-smoothstep(.38,.5,max(abs(cell.x),abs(cell.y))));
    // Analytic height gradient. The area correction suppresses shimmer
    // as each shallow pore basin becomes smaller than one pixel.
    vec2 grad=hole*q*(.0116/filtered);
    vec3 slope=-(crossX*dot(sx,grad)+crossY*dot(sy,grad))*sign(det)/max(abs(det),.00001);
    float anatomical=exposed*(1.-.67*fold);
    epidermalAdjustment=anatomical*(.019+.031*islands+.034*mid+.063*hole-.016*T);
    variation=vec4(islands,mid,hole,anatomical);
    vec3 mapDelta=normalSample-N*dot(N,normalSample);
    // Preserve pores where resolved, reduce sparkle when individual grooves
    // are smaller than a pixel at gameplay distances.
    mapDelta*=mix(.51,.96,fade);
    slope*=inversesqrt(max(1.,107.*dot(slope,slope)));
    return normalize(N+mapDelta+anatomical*slope);
}
