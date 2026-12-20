// Keep fine hair next to the ear. The short rooted guides otherwise get
// the same millimetres of lift and curl as an entire shoulder-length lock.
float edgeTemple=smoothstep(.049,.065,-p.x)*smoothstep(.014,.049,p.z)*
  (1.-smoothstep(.086,.129,p.z))*(1.-smoothstep(1.599,1.635,p.y))*
  smoothstep(1.503,1.559,p.y);
thick*=1.-edgeTemple*(.68+.23*softFly)*(1.-swept);
if(looseStyle<.5){
  float shortRoot=1.-smoothstep(.0016,.0058,length(path.xyz));
  float settled=shortRoot*(1.-.58*loose);
  vec3 comb=origin.xyz+radius.xyz*s+bend.xyz*s*s;
  p=mix(p,comb,.74*settled+(1.-settled)*softFly*.34);
  thick*=1.-.43*settled-.29*softFly;
  if(swept>.5) {
    // Vary the point at which the roots surface, then let a few fine
    // strands turn back toward the brow. All offsets remain in rest space.
    float rootLine=(1.-smoothstep(.04,.16,t))*smoothstep(.054,.108,origin.z);
    float fly=smoothstep(.65,.99,seed);
    float curlBack=rootLine*(.0015+.0048*fly);
    p-=tangent*curlBack;
    p+=radial*curlBack*.63;
    thick*=1.-rootLine*(.49+.28*fly);
    if(curtain)thick*=1.-.63*smoothstep(.047,.080,p.z)*smoothstep(.049,.067,abs(p.x));
  }
}
// Soften the abrupt change in height between crossed roots and the
// first lifted hairs. Keep a shallow asymmetry on each side of the part.
if(looseStyle>.5 && (part||region==3)){
  float seam=smoothstep(1.701,1.735,p.y)*smoothstep(.015,.064,p.z)*
    (1.-smoothstep(.135,.168,p.z))*(1.-smoothstep(.005,.032,abs(p.x)));
  float roots=1.-smoothstep(.0,.085,t);
  p+=radial*seam*(.0037*roots-.0011-.0013*smoothstep(-.007,.008,p.x));
}
