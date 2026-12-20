// Keep the choker's baked shadow below the seam. All outfits meet the head
// at 1494.57–1503.56 mm with the same linear base colour (sRGB #e8c2b4).
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.806952,.539479,.456411),smoothstep(1481.,1494.,vSkinRest.y));
float skinCoverage=(1.-smoothstep(1454.,1493.,vSkinRest.y));
vec3 tw=vSkinAxis*vSkinAxis;
tw*=tw;
tw/=max(.001,tw.x+tw.y+tw.z);

vec3 uvSkin=vSkinRest/78.91;
vec4 fieldX=texture2D(bodyRelief,uvSkin.yz+vec2(.33,.62));
vec4 fieldY=texture2D(bodyRelief,uvSkin.zx+vec2(.75,.14));
vec4 fieldZ=texture2D(bodyRelief,uvSkin.xy+vec2(.09,.28));
vec2 tint=(fieldX.ba*tw.x+fieldY.ba*tw.y+fieldZ.ba*tw.z)*2.-vec2(1.016,1.012);
vec3 gradient=bodySlope(fieldX.rg,fieldY.rg,fieldZ.rg,tw);

vec3 q=vSkinRest/384.81;
vec4 midX=texture2D(bodyRelief,q.yz);
vec4 midY=texture2D(bodyRelief,q.zx);
vec4 midZ=texture2D(bodyRelief,q.xy);
vec2 clouds=(midX.ba*tw.x+midY.ba*tw.y+midZ.ba*tw.z)*2.-vec2(1.016,1.012);
vec3 medium=bodySlope(midX.rg,midY.rg,midZ.rg,tw);

// Coordinates are in the GLB bind pose, in millimetres. These low-frequency
// masks cover both sides and remain attached to their joints when posed.
vec3 local=vec3(abs(vSkinRest.x),vSkinRest.yz);
// Use overlapping ranges in bind space. At the cutoffs the largest
// discarded weights are less than 2e-6. Keep derivatives outside the branches.
float sternum=0.,pectoral=0.,shoulder=0.,axilla=0.,elbow=0.,breastbone=0.,clavicle=0.,hollow=0.,neckCord=0.,blade=0.;
float radiusArm=0.,wrist=0.,knuckle=0.,finger=0.,waist=0.,abdomen=0.,midline=0.,iliac=0.,spine=0.;
if(local.y>814.) {
    float back=1.-smoothstep(-47.,-19.,local.z);
    axilla=bodyPatch((local-vec3(139.,1323.,23.))/vec3(32.,51.,72.));
    elbow=bodyPatch((local-vec3(305.,1204.,29.))/vec3(51.,45.,61.));
    shoulder=bodyPatch((local-vec3(174.,1386.,32.))/vec3(52.,39.,77.));
    breastbone=bodyPatch((local-vec3(0.,1426.,84.))/vec3(17.,17.,34.));
    sternum=bodyPatch((local-vec3(0.,1352.,138.))/vec3(11.,31.,39.));
    pectoral=bodyPatch((local-vec3(51.,1364.,147.))/vec3(37.,32.,46.));
    // Match the crest of the fitted torso, including the lateral downturn.
    float clavicleHeight=local.y-1424.-14.*smoothstep(6.,88.,local.x)+5.*smoothstep(98.,146.,local.x);
    float span=smoothstep(5.,27.,local.x)*(1.-smoothstep(109.,151.,local.x))*smoothstep(14.,54.,local.z);
    clavicle=span*exp2(-.012*clavicleHeight*clavicleHeight);
    hollow=span*exp2(-.007*(clavicleHeight-12.)*(clavicleHeight-12.));
    neckCord=bodyPatch((local-vec3(22.+.48*(local.y-1440.),1451.,57.))/vec3(11.,33.,32.));
    blade=back*bodyPatch(vec3((local.xy-vec2(77.,1331.+.34*local.x))/vec2(41.,27.),0.));
    // Track the radial side of the forearm between elbow and wrist in bind space.
    vec3 forearm=local-vec3(364.,1138.,104.);
    radiusArm=bodyPatch(vec3(forearm.x+.91*forearm.y-22.,forearm.y,
                                   forearm.z+1.14*forearm.y)/vec3(19.,59.,47.));
    wrist=bodyPatch((local-vec3(424.,1072.,179.))/vec3(36.,31.,43.));
    knuckle=bodyPatch((local-vec3(462.,1024.,245.))/vec3(42.,21.,49.));
    finger=smoothstep(389.,432.,local.x)*(1.-smoothstep(1004.,1041.,local.y));
    waist=bodyPatch((local-vec3(58.,1102.,121.))/vec3(63.,78.,56.));

    abdomen=bodyPatch((local-vec3(36.,1124.,123.))/vec3(33.,79.,40.));
    midline=bodyPatch((local-vec3(0.,1161.,123.))/vec3(10.,48.,38.));
    // Exposed torsos already carry a recessed navel and its vertex tint.
    iliac=bodyPatch((local-vec3(81.,1058.+.58*(local.x-81.),96.))/vec3(33.,14.,39.));
    spine=back*bodyPatch((local-vec3(0.,1324.,-66.))/vec3(18.,113.,62.));
}
float knee=0.,shin=0.,patella=0.,recess=0.,tendon=0.,tibia=0.,quadriceps=0.,ankle=0.,ankleBone=0.,calf=0.;
if(local.y<1040.) {
    knee=bodyPatch((local-vec3(142.,520.,87.))/vec3(44.,46.,50.));
    shin=bodyPatch((local-vec3(151.,343.,64.))/vec3(40.,134.,48.));
    // Trace the sloping tibial axis in the bind pose. The broad pads above
    // the knee roll into the kneecap and two shallow lateral depressions.
    vec2 joint=vec2(local.x-137.+.204*(local.y-520.),local.y-520.);
    patella=bodyPatch(vec3(joint/vec2(22.,25.),(local.z-100.)/35.));
    recess=bodyPatch((vec3(abs(joint.x),joint.y,local.z)-vec3(26.,-2.,87.))/vec3(12.,18.,26.));
    tendon=bodyPatch((vec3(joint,local.z)-vec3(0.,-30.,86.))/vec3(23.,9.,21.));
    tibia=bodyPatch((local-vec3(159.-.117*(local.y-380.),365.,69.))/vec3(15.,116.,36.));
    quadriceps=bodyPatch((local-vec3(118.-.114*(local.y-625.),636.,112.))/vec3(36.,104.,39.));
    ankle=bodyPatch((local-vec3(171.,143.,16.))/vec3(35.,39.,41.));
    ankleBone=bodyPatch(vec3(abs(local.x-172.)-21.,local.y-129.+.22*(local.x-172.),
                                   local.z-13.)/vec3(11.,17.,22.));
    calf=bodyPatch((local-vec3(151.,372.,-30.))/vec3(43.,88.,34.));
}
float innerThigh=bodyPatch((local-vec3(42.,783.,4.))/vec3(38.,144.,98.));
float raised=.39*clavicle-.23*hollow-.42*breastbone-.29*sternum+.34*pectoral-.76*axilla+1.23*shoulder+.85*neckCord+
             2.63*patella-.97*recess-.55*tendon+1.47*tibia+1.75*quadriceps+1.08*calf+.82*ankleBone+
             1.35*abdomen-.54*midline+.78*iliac+.54*knuckle+
             2.25*blade-1.08*spine+1.14*radiusArm;

float bend;

// A texel covers 0.154 mm in the fine field. Fade the fine slopes first as
// their projected area falls below one pixel. Keep the large contours.
vec3 pixelX=dFdx(vSkinRest),pixelY=dFdy(vSkinRest);
float epidermis=1.-smoothstep(.027,.68,max(dot(pixelX,pixelX),dot(pixelY,pixelY)));
vec3 projected=bodyMicroNormal(normal,nonPerturbedNormal,(.149+.218*epidermis)*gradient+.077*medium,
                               raised,pixelX,pixelY,skinNormal,bend);
float curvature=.30*bend+.70*clamp(.52*shoulder+.87*knee+.39*elbow+.42*wrist+.64*knuckle+
                       .29*shin+.37*ankle+.61*finger+.21*clavicle,0.,1.);
float circulation=.46*shoulder+.63*elbow+.42*knee+.54*knuckle+.23*finger+.13*waist
                 +.26*ankle+.24*ankleBone+.22*blade+.17*patella;
float blood=circulation+.41*tint.y+.37*clouds.y+.071*clouds.x;
float cool=.51*wrist+.24*radiusArm+.16*shin;
vec3 undertone=vec3(1.013,.996,1.014)+vec3(.115,-.132,-.063)*blood+vec3(-.044,.008,.021)*cool;
float reliefShade=1.+.091*clavicle-.157*hollow-.117*breastbone-.220*sternum+.033*pectoral-.072*axilla
                  +.022*shin-.097*innerThigh-.102*spine+.058*blade+.041*neckCord
                  +.064*patella-.076*recess-.045*tendon+.036*tibia+.033*quadriceps
                  +.044*radiusArm+.045*ankleBone+.027*calf
                  +.026*abdomen-.034*midline+.022*iliac;
float basin=max(0.,-.113-tint.x);
float grainTone=1.+.037*tint.y+.028*clouds.x+.017*clouds.y+(.56+.44*epidermis)*(.152*tint.x-.056*basin);
diffuseColor.rgb*=mix(vec3(1.+neckGrain(fieldZ,vSkinRest.x)),undertone*(reliefShade*grainTone),skinCoverage);

// Texture and pore slope modulate the oil layer, not the colour of its
// reflection. The authored Street roughness remains beneath this variation.
float oil=.56+.15*clavicle+.20*shoulder+.19*shin+.13*quadriceps+.16*blade+.10*calf
          +.13*radiusArm+.16*patella+.08*ankleBone-.058*waist-.14*elbow-.09*ankle-.11*knee-.16*finger;
float film=oil+.32*tint.x+.24*clouds.x+.16*tint.y+.12*clouds.y;
roughnessFactor=mix(.515,clamp(roughnessFactor+.104-.135*film+.07*basin+.021*bend-.014*shoulder-.025*clavicle,.395,.66),skinCoverage);
normal=normalize(mix(nonPerturbedNormal,normal+projected,skinCoverage));
skinNormal=normalize(mix(nonPerturbedNormal,skinNormal,skinCoverage));
skinSpread=1.+skinCoverage*(.26*curvature+.098*blood);
float thin=clamp(.80*finger+.21*knuckle+.12*wrist+.05*ankle,0.,1.);
skinTransmission=diffuseColor.rgb*thin*vec3(.143,.055,.025);
skinF0=.022*(1.-.57*sternum);
skinGrazing=1.-.63*sternum;
skinFilm=(.009+skinCoverage*(.016*film+.047*clavicle+.046*shoulder+.022*pectoral+.014*shin))*(1.-.68*sternum);
