// Contact shading adapted from Humanoit's
// cornea.js (c) 2026 Avetis Zakharyan and contributors, MIT, public/credits/Humanoit.txt.
// The eyelid arcs use the same rest-space chart as the fitted Serin mesh.
// An asymmetric blink selects its own lid even while the eye is rotating.
float atlasX = abs(vOrbitMM.x);
float outside = (atlasX-46.15) / 5.85;
float vertical = (vOrbitMM.y-1626.75)/4.6;
float tailEase = exp(-outside*outside-vertical*vertical);
atlasX += .64*tailEase;
float u = atlasX/.965 - 31.83;
float y = (vOrbitMM.y-1602.+.18*tailEase) / 1.039 - 25.54;
float blink = clamp(mix(eyeExpression.y, eyeExpression.x, step(0.,vOrbitMM.x)),0.,1.);
float smile = eyeExpression.z;
float tail = smoothstep(7.,15.2,u);
float cant = .35*(1.-smoothstep(-13.,0.,u)) + .18*smoothstep(0.,10.,u)
           - .47*smoothstep(10.,17.,u) - 1.63*smoothstep(4.17,16.17,u);
float top = cant + 3.25 - .010*u - .0169*u*u + .47*tail
          - 4.44*(1.-smoothstep(-15.6,-2.,u)) - .53*smoothstep(13.,17.,u) + .21*smile;
float t = clamp((atlasX-15.5)/30.9,0.,1.);
float drop = (.87/1.039)*4.*t*(1.-t)*(.59+.82*t);
top -= .34*smoothstep(1.,9.,u)*(1.-smoothstep(10.,16.,u));
float bottom = cant - 5.02 + .069*u + .0121*u*u + .32*tail + .41*smile - drop;
bottom += .46*smoothstep(0.,6.,u)*(1.-smoothstep(7.,12.,u));
float shut = -4.93 + .0058*(u+1.83)*(u+1.83) + .031*(u+1.83) + .43*smile;
float above = mix(top,shut,blink)-y;
float below = y-mix(bottom,shut,blink);
float canthi = smoothstep(7.2,16.1,abs(u));
float lash = .235+.765*smoothstep(-.25,6.7,above);
float contact = lash*(.68+.32*smoothstep(-.38,1.74,below))*(1.-.24*canthi);
float openEye = smoothstep(.36,2.,above+below) * globeFront;

// Muted bounce from the lids and the lower hemisphere. Bound the sharp
// punctual-light reflection before adding the finite window aperture.
vec3 colour = totalDiffuse * contact * mix(vec3(1.),vec3(1.14,.96,.91),canthi);
float indirect = clamp(luminance(reflectedLight.indirectDiffuse)/max(.003,luminance(diffuseColor.rgb)),0.,1.);
vec3 roomLight = totalSpecular / (1.+37.*totalSpecular);
colour += roomLight * (.42+.29*contact);
float locality = indirect * openEye;
float nasal = 1.-smoothstep(-12.,-4.,u);
colour *= 1. - nasal*vec3(.19,.26,.25);
colour += locality * vec3(.014,.015,.017) * irisMask * (.57+.43*contact);
float low = exp2(-1.22*(below-.57)*(below-.57));
float wet = openEye * smoothstep(-.17,1.18,above) * (1.-canthi);
float edge = exp2(-.90*(radiusMM-5.1)*(radiusMM-5.1));
colour += locality * contact * edge * (1.-smoothstep(-3.,1.,pole.y)) * vec3(.016,.009,.008);
colour += indirect * (1.-irisMask) * (vec3(.040,.035,.042)*wet
          + vec3(.073,.039,.034)*(low+canthi)*openEye);
float tearAA = clamp(.53*fwidth(below),.045,.74);
float crease = (below-.15-.034*sin(3.*u))/(.12+tearAA);
float meniscus = (.64+.22*cos(2.11*u)+.14*sin(4.83*u))*exp(-crease*crease);
colour += vec3(.020,.017,.019)*indirect*wet*meniscus/(.14+tearAA);

// Resolve the key window in view space from the rotating corneal cap.
// A second, dimmer pane and the surrounding room share the same Fresnel lobe.
#if NUM_DIR_LIGHTS > 0
  vec3 reflected = reflect(-normalize(vViewPosition),normalize(vCapNormal));
  vec3 pane = normalize(directionalLights[0].direction+vec3(0.,0.,.49));
  vec3 axis = normalize(cross(abs(pane.y)>.95 ? vec3(1.,0.,0.) : vec3(0.,1.,0.),pane));
  vec2 uvPanel = vec2(dot(reflected,axis),dot(reflected,cross(pane,axis)));
  float area = clamp(.43*length(fwidth(uvPanel)),.009,.27);
  float windowDistance = length(max(abs(uvPanel)-vec2(.025,.015),0.));
  float glint = 1.-smoothstep(.016-area,.040+area,windowDistance);
  float spill = exp(-28.*dot(uvPanel,uvPanel));
  vec2 secondary = (uvPanel-vec2(.141,-.042))/vec2(.012+area,.038+area);
  vec2 slit = (uvPanel-vec2(-.211,-.095))/vec2(.024+area,.013+area);
  vec2 streak = (uvPanel-vec2(.46,-.087))/vec2(.041+area,.025+area);
  float panel = .67*glint + .025*spill + .25*exp(-dot(secondary,secondary))
              + .21*exp(-dot(slit,slit)) + .18*exp(-dot(streak,streak));
  float horizon = reflected.y-.19 + .12*reflected.x;
  float sky = exp(-24.*horizon*horizon);
  colour += locality * sky * irisMask * vec3(.008,.011,.017);
  panel *= min(1.,.082/area) * smoothstep(.72,.96,dot(reflected,pane));
  colour += wet*irisMask*panel*directionalLights[0].color*vec3(.52,.54,.57);
#endif
outgoingLight = colour;
