precision highp float;
precision highp int;
attribute vec3 position;
uniform highp sampler2D guides;
uniform highp sampler2D seeds;
uniform highp sampler2D palette;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform vec4 display;
uniform vec3 keyDirection;
uniform vec3 rimDirection;
uniform vec3 fillDirection;
uniform vec3 keyColor;
uniform vec3 rimColor;
uniform vec3 fillColor;
uniform float silver;
uniform vec4 thinning;
uniform vec4 lockFlow;
uniform vec3 freeEnds;
varying vec4 strandColor;
varying vec2 lateral;

mat4 bone(int index) {
  int d=index*4;
  int w=textureSize(palette,0).x;
  ivec2 q=ivec2(d%w,d/w);
  return mat4(texelFetch(palette,q,0),texelFetch(palette,q+ivec2(1,0),0),
              texelFetch(palette,q+ivec2(2,0),0),texelFetch(palette,q+ivec2(3,0),0));
}

// SHADING

void main() {
  int id=gl_InstanceID;
  int rank=id%int(thinning.y);
  int offset=(id/int(thinning.y))*int(thinning.z);
  id=offset+rank;
  ivec2 pair=ivec2(2*(id%256),id/256);
  vec4 fiber=texelFetch(seeds,pair,0);
  float looseStyle=step(.125,fract(fiber.x*8.));
  float seed=fiber.z;
  float loose=step(fiber.w,0.);
  float thick=abs(fiber.w);
  float t=position.y;
  int row=int(fiber.x);
  ivec2 base=ivec2(int(position.z)*4,row);
  vec4 origin=texelFetch(guides,base,0);
  vec4 radius=texelFetch(guides,base+ivec2(1,0),0);
  vec4 bend=texelFetch(guides,base+ivec2(2,0),0);
  vec4 path=texelFetch(guides,base+ivec2(3,0),0);
  float w2=2.*fract(path.w);
  float reach=2.*fract(origin.w);
  mat4 skin=bone(int(origin.w))*(1.-bend.w-w2);
  if(bend.w>.00001) skin+=bone(int(radius.w))*bend.w;
  if(w2>.00001) skin+=bone(int(path.w))*w2;
  vec4 variationData=texelFetch(seeds,pair+ivec2(1,0),0);
  float salt=variationData.x;
  float lift=variationData.y;
  float a=variationData.z;
  float group=variationData.w;
  int region=int(round(fract(fiber.x)*8.));
  bool part=region==0;
  bool curtain=region==1;
  bool longLock=region==2||region==4;
  vec3 tangent=path.xyz*inversesqrt(max(1.e-20,dot(path.xyz,path.xyz)));
  vec3 radial=normalize(vec3(origin.x,max(0.,origin.y-1.60)*.98,origin.z-.037));
  // At a collapsed strip or parallel guide a fixed vector epsilon can
  // send the ends diagonally out of the band. Preserve the radial frame.
  vec3 crossAxis=cross(tangent,radius.xyz);
  vec3 localNormal=crossAxis*inversesqrt(max(1.e-14,dot(crossAxis,crossAxis)));
  // Smoothly use the broad scalp normal at twists instead of flipping
  // the offset as a tilted guide changes sides.
  float facingGuide=dot(localNormal,radial);
  vec3 outer=normalize(radial*.35+localNormal*clamp(facingGuide*2.4,-1.,1.));
  float wave=6.2831853*seed+t*(4.+a*8.);
  float spread=sin(3.14159265*t);
  float lane=fiber.y;
  float tuft=sin(19.3*lane+group*6.3+2.9*t);
  float split=sin(7.5*lane+4.7*group+3.2*t);
  float s=lane + ((.043+.18*loose)*sin(wave)+.034*tuft+.057*split)*spread;
  if(region==4) s*=1.-.17*smoothstep(.32,.71,t);
  float spreadMM=longLock?5.6:curtain?1.3:3.2;
  float liftM=(.1+spreadMM*lift+(longLock?12.:6.)*loose)*(.21+.79*spread);
  liftM+=.38*tuft*spread+.58*split*spread;
  float r=6.2831853*(a+.38*salt)+t*(8.+12.*salt);
  float curl=(.44+1.8*salt+3.9*loose);
  float amp=(.38+.62*spread)*(curtain?.55:1.);
  float fillet=.001*(liftM + curl*(sin(r)*.52+.17*cos(wave*2.))*amp);
  vec3 p=origin.xyz + radius.xyz*s + bend.xyz*s*s + outer*fillet;
  // Enclose the ends of each lock in a softly frayed silhouette. Extending
  // a whole card gives a clipped edge, so move individual tips in 3D.
  vec3 along=radius.xyz*inversesqrt(max(1.e-20,dot(radius.xyz,radius.xyz)));
  if(longLock) {
    vec3 guideAxis=tangent;
    float arc=6.2831853*group+.71*lane;
    float fan=smoothstep(.10,.41,t)*(1.-.48*smoothstep(.79,1.,t));
    if(region==2) {
      // Fine face-framing tracks fan out in front of each broad shoulder
      // lock. Keep the offset on the outside of the moving collar envelope.
      fan*=.43+.57*smoothstep(1.355,1.505,origin.y);
      float lean=sin(9.*t+arc);
      float bundle=cos(12.*t+.68*arc);
      p.x+=sign(origin.x)*(.008*lean+.005*bundle)*fan;
      p.z+=(.009+.006*lean+.003*split)*fan;
      tangent.x+=sign(origin.x)*(.104*cos(9.*t+arc)-.109*sin(12.*t+.68*arc))*fan;
    } else {
      // Open the transition from scalp into the undercut without lifting
      // the attached root. Varying overlap prevents a single line at the nape.
      float nape=smoothstep(1.43,1.535,origin.y)*(1.-smoothstep(1.56,1.654,origin.y));
      p.z-=nape*(.004+.011*group+.004*split)*smoothstep(-.03,.048,-origin.z);
      p.x+=s*(.0025+.0017*group)*fan;
    }
    float end=smoothstep(.53,1.,t);
    p+=along*(.0022*sin(seed*17.7+9.1*t)+.0039*split)*end;
    p+=guideAxis*(.026*(a-.46))*end;
    p+=outer*(.0044*sin(group*26.+8.*t)+.004*tuft)*end;
  } else if(curtain) {
    p+=along*(.0013*sin(seed*13.+7.1*t)+.0017*split)*spread;
    p+=tangent*(.011*(a-.5))*smoothstep(.45,1.,t);
    p.x-=sign(origin.x)*smoothstep(.0,.026,abs(origin.x))*.004*group*spread;
  } else if(part || region==3) {
    float crossPart=1.-smoothstep(.016,.23,t);
    p.x+=crossPart*(.0034*sin(a*7.8+group*21.)-.0029*tangent.x);
    p+=radial*crossPart*mix(-.0019,.001+.0031*group+.0013*a,smoothstep(.0,.083,t));
  }
  // A fine, sparsely populated veil over the main locks. The same guide
  // palette anchors these strands. Let a few of them fall slightly lower
  // at the temples and separate the wisps in front of the forehead.
  float onHead=smoothstep(1.50,1.61,origin.y);
  float overEar=smoothstep(.039,.067,abs(origin.x))*
    smoothstep(.014,.089,origin.z)*(1.-smoothstep(1.643,1.714,origin.y))*onHead;
  float skim=smoothstep(.70,.995,lift);
  float softFly=max(skim,.8*loose);
  float fine=softFly*(.81+.19*cos(wave*.74));
  float away=onHead*spread;
  float wavelet=sin(wave*.72+t*4.22);
  float driftAlong=(.0015*wavelet+.00063*cos(wave*1.82)+.0012*(a-.5))*away;
  p+=along*(driftAlong*(.42+1.46*softFly));
  p+=outer*away*(.00083*wavelet+.00067*split+fine*(.0013+.0045*seed));
  float drop=overEar*softFly*(.0028+.010*a)*(.28+.72*spread);
  p.y-=drop;
  p.x-=sign(origin.x)*drop*(.17+.12*salt);
  p.z+=drop*(.24+.29*salt);
  if(curtain) {
    float drift=(.43+1.08*softFly)*smoothstep(.19,.73,t);
    p.x+=drift*(.0021*wavelet+.0014*tuft);
    p.z+=drift*(.0016+.0015*split);
  }
  float forehead=smoothstep(1.655,1.72,origin.y)*smoothstep(.09,.142,origin.z)*
                  (1.-smoothstep(.009,.049,abs(origin.x)));
  float topCoat=smoothstep(1.701,1.748,origin.y);
  p+=radial*topCoat*(.0013+.0056*loose)*fine*(.5+.5*wavelet);
  if(curtain) p.z+=forehead*(.0018+.0083*seed);
  // A shared sweep for neighboring hairs and a finer, out-of-phase twist.
  // All variation is anchored to guide space, including during animation.
  float weave=sin((2.2+3.4*group)*lane+17.2*group+t*(4.6+4.2*group)+.44*tuft+.24*wavelet);
  float bendPhase=cos((6.1+2.5*group)*lane-14.5*group+t*(9.8-3.2*group)+.51*split+.21*wavelet);
  // A degree of independent longitudinal tilt breaks up the reflection
  // without adding random noise to the moving screen-space coverage.
  tangent=normalize(tangent + outer*((.033+.064*loose)*cos(r)+.081*(salt-.5)+.026*tuft) +
                    along*(.037*sin(wave+.2)+.021*split));
  // Lateral drag follows the simulated lock velocity. Vary the phase
  // across tufts, then along the length. The scalp and the neutral
  // inspection pose both remain anchored to the authored geometry.
  if(longLock || curtain){
    float rear=region==4?1.:0.;
    float velocity=mix(lockFlow.x,lockFlow.y,rear);
    float tail=smoothstep(.17,.94,t);
    float root=curtain?tail:tail*(1.-smoothstep(1.44,1.571,origin.y));
    float lag=lockFlow.w*(3.9+2.7*group)-t*(2.6+group);
    float ripple=sin(lag+6.28*group+1.86*lane+.15*salt);
    float drive=clamp(-velocity*(.62*split+.23*tuft+.15*weave)+
                      lockFlow.z*(.62*ripple+.21*weave+.17*tuft),-1.,1.);
    float slip=root*drive*(curtain?.0012:mix(.0033,.0072,rear));
    if(longLock && looseStyle>.5){
      // Hair within one tuft moves together. The delayed outer lengths
      // cross the core after a turn, with no added flutter at rest.
      float lagM=rear>.5?freeEnds.z:(origin.x>0.?freeEnds.x:freeEnds.y);
      float offset=clamp(.46+.39*split+.18*weave+.24*loose,0.,1.);
      float bend=tail*(1.-smoothstep(1.30,1.46,origin.y));
      slip+=lagM*bend*offset;
    }
    p.x+=slip;
    p.z+=abs(slip)*mix(.40,-.32,rear);
    tangent.x+=slip*3.2;
  }
  mat4 mv=view*world*skin;
  vec4 eye=mv*vec4(p,1.);
  vec3 T=normalize(mat3(mv)*tangent);
  // Studio cameras are orthographic. Their rays remain parallel, and their
  // projected pixel scale is independent of camera-to-eye distance.
  vec3 V=normalize(mix(-eye.xyz,vec3(0.,0.,1.),projection[3][3]));
  vec3 N=normalize(mat3(mv)*normalize(mix(radial,outer,.26)));
  vec3 across=normalize(cross(T,V)+vec3(1e-10));
  vec3 L=-normalize(mat3(view)*keyDirection);
  vec3 K=-normalize(mat3(view)*rimDirection);
  vec3 B=-normalize(mat3(view)*fillDirection);
  float clipW=projection[2][3]*eye.z+projection[3][3];
  float pixelScale=.5*display.x*projection[1][1]/max(.001,clipW);
  // Keep fine contrasts out of the subpixel, distant representation.
  float detail=smoothstep(360.,1680.,pixelScale);
  // The cuticle direction varies inside the lock. Use it only for lighting
  // so narrowing highlights do not move strand endpoints or the outline.
  vec3 direction=outer*(.118*weave+.052*bendPhase+.061*(a-.5))+
                 along*(.078*bendPhase-.067*weave+.027*wavelet);
  T=normalize(T+mat3(mv)*direction*(.37+.63*detail));
  float gauge=fract(13.31*salt+8.23*seed);
  float fineTaper=.53+salt*.29+detail*(.083*(2.*gauge-1.)-.047*weave);
  float taper=1.-.96*smoothstep(fineTaper,1.,t);
  thick*=1.+detail*(.67*(gauge-.5)+.17*weave+.084*tuft);
  float coreWidth=display.y*thick*taper*(1.-.39*loose)*pixelScale*sqrt(display.z);
  coreWidth*=1.-.32*softFly*onHead;
  // Match the box filter in fiber.frag.glsl and limit transparent overdraw.
  float edge=position.x*(coreWidth+.555);
  lateral=vec2(edge,coreWidth);
  eye.xyz+=across*(edge/pixelScale);
  gl_Position=projection*eye;
  float facing=dot(N,V);
  float under=region==4 ? (1.-smoothstep(-.78,.06,facing))*(1.-smoothstep(1.52,1.637,origin.y)) : 0.;
  float coverage=(.14+.86*smoothstep(-.28,.27,facing));
  coverage=mix(coverage,1.,smoothstep(.52,.9,t));
  if(part)coverage*=1.-smoothstep(.59,.87,t);
  if((part || region==3) && p.x<-.044){
    // Feather the transition from the tucked roots to the exposed temple.
    float helix=smoothstep(.044,.067,-p.x)*smoothstep(.012,.048,p.z)*
      (1.-smoothstep(.106,.144,p.z))*(1.-smoothstep(1.616,1.637,p.y));
    coverage*=1.-.87*helix;
  }
  if(longLock)coverage*=smoothstep(.0,.085,t);
  coverage*=1.-smoothstep(.85+salt*.13,1.,t);
  if(region==2) coverage*=(1.+.75*smoothstep(.06,.22,t)*(1.-smoothstep(.37,.59,t)))*
                         (1.-.51*smoothstep(.56,.86,t));
  float cascade=region==4 ? smoothstep(.024,.115,-origin.z)*(1.-smoothstep(1.50,1.595,origin.y)) : 0.;
  if(region==4) {
    float bank=smoothstep(1.35,1.438,origin.y)*smoothstep(.045,.095,abs(origin.x));
    float bundle=.5+.5*cos(23.*group+.6*lane+4.*t+.29*tuft);
    float tips=smoothstep(.52,.83,t);
    coverage*=mix(.19,1.56,reach)*(.82+.52*smoothstep(.29,.64,t));
    // The reader can see the opposite shoulder through the inner curve of
    // the fold. Keep a dense core at the clavicle and open it in fine locks.
    coverage*=1.+cascade*(2.8*bank+(1.12+1.1*bundle)*tips);
  }
  coverage*=1.+1.75*under;
  coverage*=sqrt(display.z)*(curtain?mix(1.20,.82,smoothstep(.38,.68,t)):1.);
  if(looseStyle>.5) {
    float closeRoot=smoothstep(1.51,1.58,p.y)*(1.-smoothstep(1.64,1.695,p.y));
    float veil=smoothstep(.032,.054,abs(p.x))*smoothstep(.033,.104,p.z)*closeRoot;
    float temple=(1.-smoothstep(.077,.105,abs(p.x)))*smoothstep(.03,.048,abs(p.x))*closeRoot;
    coverage*=1.-.72*temple*softFly;
    coverage*=1.-.41*veil*mix(.52,1.,softFly);
    if(curtain)coverage*=1.-.28*smoothstep(.46,.94,t);
  }
  float cutoff=1./display.z;
  float rank01=(float(rank)+.5)/min(thinning.z,thinning.w-float(offset));
  coverage*=1.-smoothstep(cutoff-thinning.x,cutoff+thinning.x,rank01);
  float hairline=smoothstep(1.662,1.709,origin.y)*(1.-smoothstep(1.708,1.737,origin.y))*smoothstep(.086,.148,origin.z)*(1.-smoothstep(.008,.053,abs(origin.x)));
  coverage*=1.+hairline*mix(.03,.69,silver);
  if(curtain){
    float openBangs=smoothstep(1.602,1.634,origin.y)*(1.-smoothstep(1.67,1.717,origin.y))*
      smoothstep(.104,.149,origin.z)*(1.-smoothstep(.013,.044,abs(origin.x)));
    coverage*=1.-openBangs*(.14-.33*split);
  }
  // Keep adjacent strands related across the guide, while lift and
  // cuticle tilt are stable per hair and independent of the camera.
  float colorSeed=fract(17.13*a+23.39*seed);
  float glintSeed=fract(31.61*salt+5.91*lift);
  float undertone=.5+.26*weave+.11*bendPhase+.13*split;
  float grain=.26*split+.19*tuft+.29*weave+.11*bendPhase;
  float textureGain=.45+.55*detail;
  float pigment=(1.+grain*textureGain)*(1.+(colorSeed-.5)*1.1*textureGain);
  vec3 ink=mix(vec3(.0056,.0052,.0054),vec3(.0126,.0092,.0075),undertone);
  ink*=pigment;
  vec3 pale=mix(vec3(.51,.392,.337),vec3(.94,.82,.744),undertone);
  pale*=.54+.46*pigment;
  if(part || region==3)pale*=mix(.77,1.,smoothstep(.0,.24,t));
  vec3 dye=mix(ink,pale,silver);
  float exposure=(.65+.41*lift+.10*loose)*(.56+.44*reach);
  float roll=.72+.20*split+.17*weave+.14*tuft-.043*abs(lane);
  float tilt=.046+.14*(salt-.5)+.057*split+.036*tuft+.024*wavelet;
  float bright=glintSeed*glintSeed;
  // A subpixel lock carries the mean reflected energy of its hairs.
  // E[seed]=1/2 and E[seed^6]=1/7 for the uniform per-hair seed.
  float spark=mix(.8943,.20+.56*glintSeed+2.9*bright*bright*bright,.17+.83*detail);
  float gloss=spark*roll*(.39+.87*lift);
  gloss*=1.+(.53*grain+.52*(colorSeed-.5))*textureGain;
  vec3 c=hairLighting(dye,T,N,V,L,K,B,keyColor,rimColor,fillColor,silver,exposure,tilt,gloss,detail);
  if(curtain)c*=mix(.68,.86,silver);
  if(part || region==3)c*=mix(.64+.24*silver,1.,smoothstep(.0,.21,t));
  if(region==2)c*=mix(.75+.17*silver,1.,1.-smoothstep(1.46,1.586,origin.y));
  c*=1.-smoothstep(.76,.99,abs(dot(T,V)))*mix(.68,.22,silver);
  float front=max(0.,facing);
  // Thin underlying scalp warmth at the center part. Use the displaced
  // strand positions to keep its edges fine when the head turns.
  float scalpX=-.0007+.0009*sin(92.*p.z)+.0016*(salt-.5);
  float glimpse=(1.-smoothstep(.0002,.0036,abs(p.x-scalpX)))*smoothstep(1.731,1.75,p.y)*smoothstep(.016,.060,p.z);
  float translucent=glimpse*(.3+.7*colorSeed)*(.31+.69*front);
  c+=vec3(.067,.041,.032)*translucent*(1.-silver);
  if(region==3 && looseStyle>.5){
    // Blend the free ends over the next fan of shoulder hairs. These
    // crown guides should fade with the tips, also in backlight.
    float crest=smoothstep(.036,.065,origin.x)*(1.-smoothstep(.02,.104,origin.z));
    float taperAt=.39+.16*gauge+.03*weave;
    float merge=crest*smoothstep(taperAt,.90,t);
    coverage*=(1.-merge)*(1.-merge);
    c=mix(c,dye*1.22,smoothstep(0.,.61,merge)*(1.-silver));
  }
  c=mix(dye*.54,c,display.w);
  strandColor=vec4(c,coverage);
}
