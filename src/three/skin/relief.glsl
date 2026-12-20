uniform sampler2D bodyRelief;


// Project by the bind normal, then move the slope through the deformed surface.
// Neither the pattern nor the projection weights change during animation.
vec3 bodyMicroNormal(vec3 n,vec3 geom,vec3 gradient,float height,
                     vec3 pixelX,vec3 pixelY,out vec3 lowNormal,out float bend) {
    vec3 dx=dFdx((-vViewPosition))*1000.,dy=dFdy((-vViewPosition))*1000.;
    vec3 a=cross(dy,n), b=cross(n,dx);
    float det=dot(dx,a);
    float inv=sign(det)/max(abs(det),.000001);
    vec3 macro=-(a*dFdx(height)+b*dFdy(height))*inv;
    vec3 micro=(a*dot(pixelX,gradient)+b*dot(pixelY,gradient))*inv;
    vec3 relief=macro+micro;
    // Angular rate per millimetre, from the posed surface rather than
    // the noisy slope map. Limit its influence at triangle boundaries.
    vec3 gx=dFdx(geom),gy=dFdy(geom);
    float rate=(dot(gx,gx)+dot(gy,gy))/max(.000001,dot(dx,dx)+dot(dy,dy));
    bend=smoothstep(.000039,.00114,rate);
    lowNormal=normalize(n+macro*inversesqrt(max(1.,12.*dot(macro,macro))));
    return relief*inversesqrt(max(1.,12.*dot(relief,relief)));
}

float bodyPatch(vec3 radial) {
    return exp2(-1.442695*dot(radial,radial));
}

// The same field stores local slope and two frequencies of pigmentation.
// Both layers are prefiltered by their actual projected footprint.
vec3 bodySlope(vec2 x,vec2 y,vec2 z,vec3 w) {
    return vec3(0.,x*2.-1.004)*w.x+vec3(y.y*2.-1.004,0.,y.x*2.-1.004)*w.y+
           vec3(z*2.-1.004,0.)*w.z;
}
