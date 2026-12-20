// One UV chart and one colour stream for both dyes. Protect the pin,
// shoes and waistband which share the upper garment's binding material.
#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
if (loomWash.w > 0.) {
    float v=vColor.r;
    if (loomWash.w < 1.5) {
        vColor.rgb=(.085+.815*v)*vec3(.72+.57*v,.92+.16*v,1.165-.33*v);
    } else {
        bool pin=position.y>1.21 && position.y<1.304 && abs(position.x)<.058;
        vColor.rgb=position.y>1.15 && !pin ? vec3(.255+.745*v) : vColor.rgb*loomWash.rgb;
    }
}
#endif
