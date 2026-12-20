varying vec3 roomPoint;
uniform float afterDark;
#ifdef DISTANT_HORIZON
uniform sampler2D lowerDistrict;
#endif

// The horizon meets a horizontal district map. Project the viewing ray
// onto that same ground plane at the foot of the cylindrical backdrop, so
// the two samples register continuously when leaning out over the city.
vec3 lowerCity(vec3 c, vec3 p){
  float warm=smoothstep(-.015,.15,c.r-c.b)*smoothstep(.18,.84,c.r);
  vec3 daylight=mix(c,vec3(.21,.32,.56),.16);
  vec3 night=vec3(.008,.022,.051)+c*c*vec3(.22,.57,.89);
  night=mix(night,vec3(1.28,.553,.247),warm);
  vec3 haze=mix(vec3(.218,.333,.535),vec3(.049,.089,.211),afterDark);
  return mix(mix(daylight,night,afterDark),haze,.78*smoothstep(35.,158.,length(p.xz)));
}

vec3 highSky(vec3 point){
  float f=1.-abs(normalize(point).y);
  vec3 above=vec3(.016,.031,.119)+vec3(.084,.168,.427)*f*f;
  vec3 dusk=vec3(.003,.005,.024)+vec3(.017,.029,.114)*f*f;
  return mix(above,dusk,afterDark);
}

vec3 cityColour(vec4 source) {
  vec3 c=source.rgb;
  float d=dot(roomPoint,roomPoint);
  #ifdef HARBOUR
    float dome=step(48000.,d);
    // Protect the pale roof profiles against the bright twilight sky.
    c*=mix(vec3(1.),c*vec3(.69,.831,.98),.86);
  #endif
  #ifdef DISTRICT
    vec3 result=lowerCity(c,roomPoint);
  #else
    float mist=smoothstep(650.,6500.,d)*(1.-smoothstep(8300.,18000.,d));
    float warmGlass=smoothstep(-.015,.155,c.r-c.b)*smoothstep(.16,.81,c.r);
    float coolGlass=smoothstep(.47,.98,c.r)*smoothstep(.52,.97,c.g);
    float low=1.-smoothstep(-2.,6.,roomPoint.y);
    vec3 lights=(vec3(.045,.56,.91)*coolGlass+vec3(.05,.074,.209)*c.b)*low;
    vec3 night=vec3(.007,.012,.04)+c*c*vec3(.244,.318,.532);
    night+=vec3(.076,.002,.047)*c.r+lights;
    night=mix(night,vec3(1.29,.634,.323),warmGlass);
    night=mix(night,vec3(.047,.113,.322),mist*.23);
    vec3 day=mix(c,vec3(.247,.38,.697),mist*.26);
    day+=warmGlass*vec3(.31,.132,.06);
    #ifdef DISTANT_HORIZON
      day*=mix(vec3(.94,.957,1.),vec3(.47,.592,.878),smoothstep(1.,33.,roomPoint.y));
      night*=mix(vec3(1.),vec3(.58,.63,.73),smoothstep(3.,35.,roomPoint.y));
    #endif
    vec3 result=mix(day,night,afterDark);
    #ifdef DISTANT_HORIZON
      if(roomPoint.y< -36.){
        vec3 ray=roomPoint-cameraPosition;
        vec3 below=cameraPosition+ray*((-82.-cameraPosition.y)/min(-.001,ray.y));
        vec2 districtUV=vec2(.5+below.x/504.,.44+.56*(35.-below.z)/262.);
        vec3 base=textureLod(lowerDistrict,districtUV,.35).rgb*vec3(.81,.87,.94)*diffuse;
        result=mix(lowerCity(base,below),result,smoothstep(-77.,-36.,roomPoint.y));
      } else result=mix(highSky(roomPoint),result,source.a);
    #endif
    #ifdef HARBOUR
      result=mix(result,highSky(roomPoint),dome);
    #endif
  #endif
  return result;
}

// Project the actual emitter positions back into the window. Only the luminous
// strips need a reflected image here, with no extra render pass or depth layer.
vec3 glazing(vec3 source) {
  vec3 direction=normalize(roomPoint-cameraPosition);
  vec3 ray=vec3(direction.xy,max(.01,-direction.z));
  vec3 pane=cameraPosition+direction*((cameraPosition.z+8.)/ray.z);
  float f=1.-ray.z;
  vec3 tint=vec3(1.)-f*f*vec3(.132,.095,.047);
  vec2 canopy=pane.xz+ray.xz*((4.758-pane.y)/max(.024,ray.y));
  float ring=abs(length(canopy)-2.771);
  float lens=exp2(-ring*18.)*smoothstep(.10,.22,ray.y);
  vec2 jamb=pane.yz+ray.yz*((9.43-sign(ray.x)*pane.x)/max(.016,abs(ray.x)));
  float side=exp2(-abs(abs(jamb.y)-5.49)*12.)*smoothstep(.22,.71,ray.z)*
        smoothstep(.39,.85,jamb.x)*(1.-smoothstep(4.51,4.98,jamb.x));
  vec3 light=mix(vec3(1.,.79,.56),vec3(1.,.39,.64),afterDark);
  return source*tint+light*(.017*lens+.028*side)*(1.-.51*afterDark);
}
