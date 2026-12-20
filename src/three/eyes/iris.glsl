// Refraction into a recessed brown iris. Keep the limbus on the outer
// surface as the pupil and collarette move under the curved tear film.
vec2 pole = vGlobeMM.xy;
float radiusMM = length(pole);
float eyePixel = clamp(.5 * length(fwidth(pole)), .025, 2.);
float irisMask = 1. - smoothstep(6.04 - eyePixel, 6.47 + eyePixel, radiusMM);
float globeFront = smoothstep(10., 14., vGlobeMM.z);
float detail = 1. - smoothstep(.105, .77, eyePixel);
vec2 capXY = pole * .118;
vec3 capN = normalize(vec3(capXY, sqrt(max(.075, 1. - dot(capXY,capXY)))));
vec3 corneaRay = refract(-normalize(vEyeView), capN, 1./1.376);
vec3 chamberRay = refract(corneaRay, capN, 1.376/1.336);
vec2 stroma = pole + (1. - smoothstep(4.6,6.37,radiusMM)) *
  (.46 * corneaRay.xy / max(.42,-corneaRay.z) +
   max(.15,2.38 - .037*radiusMM*radiusMM) * chamberRay.xy / max(.39,-chamberRay.z));
float rho = length(stroma);
float pupilAA = clamp(.55*fwidth(rho), .025, .93);
float pupil = 1. - smoothstep(2.12-pupilAA, 2.26+pupilAA, rho);
// Integrate the two angular frequencies separately as the iris recedes.
// Different phase per eye avoids reflected copies of the same fibres.
float span = eyePixel / max(1., rho);
float theta = atan(stroma.y, stroma.x+.00001) + sign(vOrbitMM.x)*.165;
float curl = 1.39*sin(11.*theta+.71*rho) + .85*sin(21.*theta-.85*rho);
float radial = sin(43.*theta+curl+.48*rho)*(1.-smoothstep(.022,.067,span));
float fibre = sin(112.*theta+2.18*curl+1.07*rho)*(1.-smoothstep(.011,.032,span));
float collar = rho - 3.38 + .24*radial + .19*sin(13.*theta);
float mantle = exp(-.69*(rho-4.18)*(rho-4.18));
float rim = smoothstep(5.05,6.13,radiusMM);
vec3 amber = vec3(.017,.013,.012) + vec3(.029,.020,.016)*mantle;
amber *= .93 + .10*(1. - smoothstep(-3.,1.4,stroma.y)) +
         detail*(.15*radial + .12*fibre + .09*sin(17.*theta-.66*rho));
amber += vec3(.019,.011,.006)*exp(-6.*collar*collar)*detail;
amber = mix(amber, diffuseColor.rgb, .11*detail) * (1.-.63*rim);
vec3 irisColour = mix(amber, vec3(.0055,.005,.0058),pupil);
vec3 sclera = mix(vec3(.474,.446,.448),diffuseColor.rgb,smoothstep(6.86,8.7,radiusMM));
float vessel = sin(.93*pole.y + 1.09*sin(radiusMM*.81 + .34*pole.y) + .31*radiusMM);
sclera *= 1. - vec3(.021,.091,.069) * detail * smoothstep(7.,13.,radiusMM)
          * (1. - smoothstep(0.,.14,abs(vessel)));
sclera *= vec3(.77,.77,.81);
diffuseColor.rgb = mix(diffuseColor.rgb,mix(sclera,irisColour,irisMask),globeFront);
