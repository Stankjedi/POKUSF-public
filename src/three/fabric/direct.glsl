// Three has already applied the light's visibility, attenuation and
// shadow map here. Preserve the physical BRDF and share that same input
// with both families of yarn, including on animated and reflected views.
#undef RE_Direct
#define RE_Direct(L,P,N,V,C,M,R) RE_Direct_Physical(L,P,N,V,C,M,R); loomReturn+=(L).color*loomGlint(V,(L).direction,N,loomWarp,loomLobes,loomNap)
