{
  vec3 N=normal;
  vec3 V=normalize(vViewPosition);
  float grain=1.;
  vec3 T=vec3(0.,-1.,0.);
  #ifdef USE_MAP
    vec2 dx=dFdx(vMapUv),dy=dFdy(vMapUv);
    float handedness=sign(dx.x*dy.y-dx.y*dy.x);
    vec3 axis=(dy.x*dFdx(vViewPosition)-dx.x*dFdy(vViewPosition))*handedness;
    T=normalize(axis-N*dot(axis,N)+vec3(1e-13));
    grain=clamp(dot(diffuseColor.rgb,vec3(30.,42.,24.))*mix(.42,1.,silver),.25,1.75);
  #endif
  vec3 L=-normalize(mat3(viewMatrix)*keyDirection);
  vec3 B=-normalize(mat3(viewMatrix)*fillDirection);
  vec3 K=-normalize(mat3(viewMatrix)*rimDirection);
  vec3 ink=vec3(.0112,.0086,.0076)*(.16+1.56*grain);
  float collar=1.-smoothstep(1.51,1.655,hairRest.y);
  float rear=1.-smoothstep(-.054,.016,hairRest.z);
  float shade=rear*collar*(1.-smoothstep(-.55,.3,dot(N,V)));
  vec3 pale=vec3(.702,.565,.493)*(.57+.43*grain)*(1.-.43*shade);
  vec3 dye=mix(ink,pale,silver);
  vec3 lit=hairLighting(dye,T,N,V,L,K,B,keyColor,rimColor,fillColor,
    silver,.79,.043,.1+.59*grain,.58);
  outgoingLight=lit*mix(1.92,1.06,silver)+.003+.018*outgoingLight;
  #ifndef OPAQUE
    float helix=smoothstep(.040,.062,-hairRest.x)*smoothstep(-.004,.028,hairRest.z)*
      (1.-smoothstep(.102,.144,hairRest.z))*smoothstep(1.57,1.60,hairRest.y)*
      (1.-smoothstep(1.634,1.652,hairRest.y));
    diffuseColor.a*=1.-helix;
  #endif
}
