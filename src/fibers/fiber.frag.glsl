precision highp float;
varying vec4 strandColor;
varying vec2 lateral;
uniform float linearTarget;
void main() {
  // Integrate the physical width over a 1.11 pixel box. The vertex shader
  // expands each side by the same half-width for stable subpixel motion.
  float r=lateral.y;
  float coverage=clamp(min(2.*r,r+.555-abs(lateral.x))/1.11,0.,1.);
  vec3 c=strandColor.rgb;
  if(linearTarget<.5)c=pow(max(c,vec3(0.)),vec3(1./2.2));
  gl_FragColor=vec4(c,min(1.,coverage*strandColor.a));
}
