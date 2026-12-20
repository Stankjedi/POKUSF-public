// Adapted for Babylon.js from Humanoit, src/hair-studio/locks/optics.js
// Copyright (c) 2026 Avetis Zakharyan and Humanoit contributors.
// MIT license in public/credits/Humanoit.txt
// Longitudinal reflection, transmission and internal reflection share a
// tangent on the shell and individual hairs. The camera can look along
// the fibre, where the azimuth is undefined and the projected area fades.
vec3 hairRay(vec3 pigment,vec3 T,vec3 N,vec3 V,vec3 L,float tilt,
             float focus,float gloss,float pale) {
  float l=dot(T,L),v=dot(T,V);
  float cosL=sqrt(max(0.,1.-l*l));
  float cosV=sqrt(max(0.,1.-v*v));
  float azimuth=clamp((dot(V,L)-v*l)/max(.14,cosL*cosV),-1.,1.);
  float opposed=.5-.5*azimuth;
  float facing=clamp(.46+.68*dot(N,L),.03,1.);
  // An extended emitter illuminates a wide range of cuticle tilts. The
  // bright centre broadens as the projected spacing becomes subpixel.
  float h=.5*(v+l);
  float r=h-tilt;
  float trt=h+.097+.43*tilt;
  float diffusion=exp2(-21.*r*r);
  float primary=exp2(-focus*r*r)*sqrt(focus/146.);
  float internal=exp2(-16.*trt*trt);
  float transmission=opposed*opposed*exp2(-12.*h*h);
  float through=mix(.083,.30,pale)*transmission;
  vec3 body=pigment*(.43*facing+through);
  float specular=facing*(1.-.79*opposed)*cosV*gloss;
  vec3 cuticle=vec3(1.,.986,.969)*(.028*diffusion+.061*primary);
  vec3 bounce=vec3(1.,.82,.68)*.069*internal*sqrt(pigment);
  return cosL*(body+specular*(cuticle+bounce));
}

vec3 hairLighting(vec3 pigment,vec3 T,vec3 N,vec3 V,vec3 L,vec3 K,vec3 B,
                  vec3 key,vec3 rim,vec3 fill,float pale,float reach,float tilt,
                  float gloss,float detail) {
  float nv=dot(N,V);
  float surface=smoothstep(-.31,.68,nv);
  float visible=mix(.62,1.,surface)*(.43+.57*reach);
  float focus=54.+92.*detail;
  float shine=gloss*reach*(.42+.58*surface)*mix(1.,2.16,pale);
  vec3 mainRay=hairRay(pigment,T,N,V,L,tilt,focus,shine,pale);
  vec3 backRay=hairRay(pigment,T,N,V,K,tilt,focus*.68,shine,pale);
  // The reflected room gives a continuous, soft return along the outer
  // arc. Its hue follows the sources, including when the light reverses.
  float slope=dot(T,V+.22*L)-1.5*tilt;
  float room=exp2(-12.*slope*slope);
  float side=1.-min(1.,abs(nv));
  float graze=side*side*max(0.,dot(N,K));
  vec3 colour=key*mainRay+.81*mix(rim,vec3(.91,.927,.97),.24)*backRay;
  colour+=pigment*(.31+.28*visible)*vec3(1.04,.99,.96);
  vec3 ambient=mix(vec3(.89,.935,1.),key,.42);
  colour+=ambient*room*shine*(.023+.008*pale);
  colour+=ambient*(.012+.017*pale)*(.25+.75*side)*gloss*reach;
  colour+=mix(vec3(1.),rim,.66)*(.074+.14*pale)*graze*gloss*reach;
  // Use the actual bounce source for light spilling past the temples.
  // Its softer, offset lobe follows each lock as the head turns.
  float b=.5*dot(T,V+B)+.123-.67*tilt;
  float fillLight=exp2(-39.*b*b)*max(0.,dot(N,B));
  colour+=fill*fillLight*(.065+.072*side)*shine;
  return colour*visible;
}
