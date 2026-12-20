varying vec2 p;
varying float part;
varying float span;
uniform vec4 goal;
uniform vec4 pulse;
uniform vec4 params;

float ink(float dist, float width, float aa) {
  return (1. - smoothstep(max(0., width-aa), width+aa, abs(dist))) * min(1., 1.84*width / aa);
}

void main() {
  float time = params.x;
  float ready = params.y;
  vec3 jade = vec3(.035,.945,.86);
  vec3 gold = vec3(1.56,.926,.363);
  vec3 hue = mix(jade, gold, ready);
  vec3 light;
  float opacity;
  if (part < .5) {
    // A run of luminous inlaid arrowheads flows towards the target.
    float chevron = abs(p.x)*.13 + p.y - time*.48;
    float aa = clamp(fwidth(chevron)*.66, .004, .13);
    float tick = ink(mod(chevron+.305,.61)-.305,.037,aa);
    float end = smoothstep(.04,.35,span - p.y - goal.z) * smoothstep(.38, .76, p.y);
    float fade = end * (1. - smoothstep(.44,.65,abs(p.x)));
    float core = ink(p.x,.015,max(fwidth(p.x),.001));
    light = mix(vec3(.012,.07,.11),hue,tick*.8+core*.2);
    opacity = (.28*tick+.52*tick*tick+.28*core) * fade;
  } else if (part < 1.5) {
    float r = length(p);
    float aa = clamp(.67 * fwidth(r), .002, .071);
    float theta = atan(p.x,p.y+.00001);
    float quarter = abs(cos(2.*theta));
    float brass = ink(r - .847,.009,aa) * (1.-smoothstep(.94,.992,quarter));
    float arc = ink(r-.969,.026,aa) * smoothstep(.08,.18,quarter);
    float tick = ink(r-1.065,.046,aa) * ink(sin(24.*theta)*r,.22,aa*24.);
    float stroke = ink(r-.97,.065,aa);
    float flower = abs(max(abs(p.x),abs(p.y)) + 3.2*min(abs(p.x),abs(p.y)) - .47);
    float seal = ink(flower,.055,aa*3.) * (1.-smoothstep(.13,.18,min(abs(p.x),abs(p.y))));
    float fill = ink(r-.717,.032,aa) * step(abs(theta), params.z*3.141593);
    float glow = exp(-12.*abs(r-.95))*(.34+.08*sin(time*3.));
    light = vec3(.022,.054,.089) + (arc + seal + fill + glow*.67)*hue + (brass+tick)*gold;
    opacity = min(1., stroke+arc+glow+brass+tick+seal+fill+.17*(1.-smoothstep(.2,.96,r)));
  } else if (part < 2.5) {
    // A floating four-point compass. Perspective and depth hide it behind legs.
    vec2 q = abs(vec2(p.x,(p.y-.32)*1.96));
    float d = max(q.x,q.y) + min(q.x,q.y)*3.1;
    float aa = clamp(fwidth(d)*.64,.016,.17);
    float core = ink(d-.864,.085,aa);
    float fill = 1.-smoothstep(.58,.92,d);
    float stem = ink(p.x,.013,max(.003,fwidth(p.x))) * smoothstep(-1.,-.3,p.y) * (1.-smoothstep(-.27,-.12,p.y));
    light = vec3(.02,.035,.071)+gold*core+hue*(stem+fill);
    opacity = min(1.,core+(1.-smoothstep(.84,1.19,d))+.68*stem+.19*exp(-3.*dot(q,q)));
    opacity *= smoothstep(.95,1.92,span);
  } else {
    float r = length(p);
    float dist = r - (.19 + 1.3*pulse.w);
    float ring = ink(dist,.018,max(.002,.66*fwidth(r)));
    light = gold*(.76+ring);
    opacity = (ring+.45*exp(-9.*abs(dist)))*(1.-pulse.w);
  }
  gl_FragColor = vec4(light,clamp(opacity,0.,1.)*(1.-smoothstep(0.,1.,params.w)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
