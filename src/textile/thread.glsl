vec3 loomUnit(vec3 v) {
    return v*inversesqrt(max(1.e-21,dot(v,v)));
}

struct LoomFrame { vec3 x; vec3 y; float cavity; };

// Transport a gradient from the surface to the posed mesh. Concave folds
// hide some incident light. Estimate curvature in inverse metres from
// the geometric normal only, before adding the texture's small slopes.
LoomFrame loomFrame(vec3 p,vec3 n,float scale) {
    vec3 dx=dFdx(p),dy=dFdy(p);
    vec3 x=cross(dy,n),y=cross(n,dx);
    float area=dot(x,dx);
    float k=sign(area)/max(1.e-12,abs(area)*scale);
    float bend=-(dot(dFdx(n),dx)+dot(dFdy(n),dy))/max(1.e-11,dot(dx,dx)+dot(dy,dy));
    return LoomFrame(x*k,y*k,smoothstep(7.,79.,bend));
}

// Each fibre family has a broader specular response across the yarn than
// along it. Their orthogonal lobes share the half vector and base width.
float loomGlint(vec3 view,vec3 light,vec3 normal,vec3 warp,vec4 lobes,vec2 pile) {
    vec3 halfDir=loomUnit(view+light);
    float nl=max(0.,dot(normal,light));
    float hn=max(0.,dot(normal,halfDir));
    float hw=dot(halfDir,warp);
    float across=max(0.,1.-hn*hn);
    float warp2=min(hw*hw,across);
    vec2 ribbon=exp2(-lobes.z*across-lobes.w*vec2(warp2,across-warp2));
    float fuzz=pile.x+pile.y*across*across;
    return nl*(dot(lobes.xy,ribbon)+fuzz);
}
