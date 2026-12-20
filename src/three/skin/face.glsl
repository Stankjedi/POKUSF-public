// Register all pigment in rest millimetres, including the moving eyelid.
// The same chart stays on the surface through blink, smile and pose.
vec3 site=skinOrigin+(vSkinRest-skinOrigin)*skinScale.xyz;
vec3 t=vec3(abs(site.x),site.yz);
t.y-=skinScale.w*smoothstep(1584.,1610.,t.y)*(1.-smoothstep(1639.,1663.,t.y))*(1.-smoothstep(51.,70.,t.x));
float front=smoothstep(78.,124.,t.z);
// The small neck UV island ends under the jaw. Land on the common
// neck colour and geometric normal before crossing that atlas edge.
float head=mix(smoothstep(1534.,1550.,vSkinRest.y),smoothstep(1511.,1540.,vSkinRest.y),front);
float ear=smoothstep(68.,79.,t.x)*smoothstep(1549.,1581.,t.y)*(1.-smoothstep(1616.,1642.,t.y));
float brow=smoothstep(1637.,1653.,t.y);
float temple=smoothstep(39.,65.,t.x)*smoothstep(1557.,1613.,t.y)*(1.-smoothstep(1680.,1718.,t.y));
float ux=t.x-31.5;
float corner=smoothstep(36.,48.,t.x);
float orbit=front*smoothstep(12.,22.,t.x)*(1.-smoothstep(43.,54.,t.x));
float blink=mix(skinExpression.y,skinExpression.x,step(0.,site.x));
float socket=orbit*(1.-smoothstep(3.5,11.,abs(t.y-1626.)));
float lower=t.y-1619.13-.0118*ux*ux-.041*ux+1.22*corner;
float upper=t.y-1632.61+.0156*(ux-.1)*(ux-.1)+.073*max(0.,31.-t.x)
                 +.71*corner+.69*(1.-smoothstep(17.,24.,t.x));
// The sculpt already has a lower lid roll. Diffuse through it once,
// without painting another bright stripe and a parallel dark crease.
float underEye=orbit*smoothstep(-12.,-5.1,lower)*(1.-smoothstep(-1.32,.27,lower));
float outerEye=front*exp2(-.018*(t.x-48.)*(t.x-48.)-.016*(t.y-1625.)*(t.y-1625.));
float crease=orbit*exp2(-.73*upper*upper)*(1.-smoothstep(.04,.89,blink));
vec2 cheekSite=(t.xy-vec2(38.,1601.+1.6*skinExpression.z))/vec2(26.,18.);
float cheek=front*exp(-dot(cheekSite,cheekSite));
vec2 wingSite=(t.xy-vec2(10.3,1589.7))/vec2(6.21,6.58);
float wing=front*exp(-dot(wingSite,wingSite));
vec2 nares=(t.xy-vec2(7.22,1586.3))/vec2(3.4,2.);
float nostril=front*exp(-dot(nares,nares));
float bridge=front*(1.-smoothstep(1.,5.,t.x))*(1.-smoothstep(6.,22.,abs(t.y-1604.)));
float noseTip=front*(1.-smoothstep(1.,9.,length((t.xy-vec2(0.,1593.))*vec2(1.,.75))));

// The authored lip colour and normal map contain the fine compressed
// grooves. Give the rolling lower surface a slightly stronger satin film.
float mouthX=abs(vSkinRest.x);
float bow=(mouthX-6.85)/4.08;
float seam=1563.26+1.08*exp(-bow*bow)-.61*exp(-.080*mouthX*mouthX)+.45*smoothstep(13.,19.,mouthX);
float lipY=vSkinRest.y-seam;
float mouth=front*(1.-smoothstep(18.,26.,mouthX))*(1.-smoothstep(9.4,15.,abs(lipY)));
float endFade=smoothstep(5.,21.,mouthX);
float lowerHeight=8.35-3.71*endFade;
float height=mix(lowerHeight,5.93-1.64*endFade,smoothstep(-2.,2.,lipY));
float arc=length(vec2(mouthX/19.6,lipY/height));
float lips=mouth*(1.-smoothstep(.215,1.21,arc));
float seal=mouth*exp2(-.52*lipY*lipY)*(1.-.68*endFade);
float vermilion=lips*exp2(-.098*(lipY+3.3)*(lipY+3.3));
float skin=head*(1.-max(lips,socket));
float openSkin=skin*smoothstep(25.,62.,t.z)*(1.-nostril);
vec4 variation;
vec2 skinChart;
vec3 pores=skinSlope(site,nonPerturbedNormal,normal,-vViewPosition,
    vec3(1.-smoothstep(5.,19.,t.x),socket,openSkin),variation,skinChart);
// Ease the slope through the lower lid and the lip-to-chin transition.
// The local up axis follows the head, including tilted poses.
float outerLip=front*(1.-smoothstep(11.,24.,mouthX))*smoothstep(3.6,9.,abs(lipY))
              *smoothstep(-21.,-12.,lipY)*(1.-smoothstep(9.,14.,lipY));
vec3 up=normalize(vSkinUp);
float slope=dot(nonPerturbedNormal,up);
float roll=underEye*.67*(.096-slope)-outerLip*.46*slope;
normal=normalize(mix(nonPerturbedNormal,mix(normal,pores,openSkin),head)+roll*up);
skinNormal=normalize(mix(nonPerturbedNormal+roll*up,normal,.155*head));

// Keep light skin at a consistent base reflectance across the hairline,
// temples and cheeks. Preserve the mark, brow pigment and lip boundary.
vec3 base=vec3(.806952,.539479,.456411);
vec3 albedo=mix(base,diffuseColor.rgb,head);
float clearSkin=smoothstep(.57,.78,albedo.r)*(1.-ear)*openSkin;
albedo=mix(albedo,base,clearSkin*(.34+.19*brow));
albedo*=1.+head*vec3(-.044,-.068,-.034);
albedo*=1.+cheek*vec3(.021,-.067,.015)*(.87+.13*skinExpression.z);
albedo*=1.+temple*vec3(.054,.104,.085)+ear*vec3(.093,.012,.006);
albedo*=1.-nostril*vec3(.12,.22,.22);
albedo*=1.-socket*vec3(.015,.032,.031)-crease*vec3(.052,.076,.082);
albedo=mix(albedo,base*vec3(.861,.782,.81),.32*underEye+.24*outerEye);
// The outside of the lip takes its colour from the adjoining skin.
// Thin the stain laterally and roll the lower edge into a narrow dimple.
float tint=1.-smoothstep(.29,.64,albedo.g/max(.02,albedo.r));
float upperLip=smoothstep(-.43,2.95,lipY);
float width=mix(.87,.977,upperLip);
float fade=mouth*(1.-lips)*mix(tint,1.,.39+.31*upperLip)*width;
albedo=mix(albedo,base*vec3(.961,.925,.928),fade);
// Keep the coral concentrated inside the bow and lower cushion.
float centre=1.-smoothstep(.20,.86,arc);
vec3 coral=albedo*vec3(1.02,.717,.663)+vec3(.198,.060,.052);
coral=mix(coral,vec3(.876,.329,.284),upperLip*.40);
coral+=centre*vec3(.017,-.004,-.001);
albedo=mix(albedo,coral,lips);
albedo=mix(albedo,vec3(.476,.124,.103),.64*seal);
// Up-facing skin at the commissure is covered by the upper lip. Use
// the bind normal so the covered surface follows the smile.
float overhang=mouth*endFade*exp2(-.12*(lipY+.83)*(lipY+.83));
overhang*=smoothstep(-.89,.42,vTissue.x);
albedo*=1.-overhang*vec3(.189,.325,.337);
// An oblique view can see the inner wall of the far corner. Limit
// transmitted brightness below the lip surface where the lips meet.
float mouthDepth=vSkinRest.z-152.+8.4*smoothstep(1.,18.,mouthX)+4.7*smoothstep(19.,25.,mouthX);
float recess=front*(1.-smoothstep(23.,26.,mouthX))*(1.-smoothstep(-3.7,-.6,mouthDepth))
            *exp2(-.17*lipY*lipY);
recess=max(vTissue.z,recess);
albedo=mix(albedo,vec3(.395,.117,.096),.95*recess);
// The cylindrical chart follows the cheek toward the ear. Cross over
// to the common body projection underneath the jaw, before the UV seam.
vec4 detail=texture2D(bodyRelief,skinChart/44.2+vec2(.09,.75));
vec2 grain=detail.ba*2.-vec2(1.016,1.012);
float poresMask=mix(.59,1.,front)*mix(.63,1.,smoothstep(1556.,1595.,t.y))*variation.w;
vec3 fleck=vec3(.113,.134,.121)*grain.x+vec3(.016,-.009,.006)*grain.y;
fleck+=vec3(.013,-.007,.005)*variation.x+.026*variation.y-.059*variation.z;
vec4 neck=texture2D(bodyRelief,vSkinRest.xy/78.91+vec2(.09,.28));
albedo*=1.+mix(vec3(neckGrain(neck,vSkinRest.x)),poresMask*fleck,head);
diffuseColor.rgb=albedo;

// The UV transport field stores the traced path length, not a painted
// highlight. Restrict transmitted light to genuinely thin tissue.
float thin=clamp(vTissue.y,0.,1.);
float path=17.*(1.-pow(thin,1./1.3));
skinTransmission=albedo*exp2(-path*vec3(.32,.79,1.26))*(.58*ear+.21*wing+.06*socket);
skinSpread=1.+head*(.21+.25*thin+.23*wing+.21*temple+.13*cheek+.92*recess);
float oil=.27*cheek+.19*brow+.69*bridge+.51*noseTip;
roughnessFactor=mix(.515,clamp(.242+.59*roughnessFactor+.018*brow-.057*oil+
                          epidermalAdjustment-.049*vermilion+.086*seal+.074*underEye-.031*grain.x*poresMask,.327,.65),head);
// The facing lip and nostril occlude the reflected panel, especially
// at grazing incidence. Hold the film only on the exposed vermilion.
float shelter=max(max(overhang,recess),max(.98*nostril,mouth*(1.-smoothstep(.89,2.8,abs(lipY)))));
float flank=front*(1.-smoothstep(6.,14.,t.x))*(1.-smoothstep(6.,20.,abs(t.y-1599.)));
shelter=max(shelter,.48*flank+.19*wing);
skinF0=(.022+head*(.008*oil+.004*vermilion))*(1.-.944*shelter)*(1.-.31*underEye);
skinGrazing=(1.-.992*shelter)*(1.-.62*flank);
skinFilm=(.009+head*(.049*oil+.018*cheek+.019*vermilion))*(1.-.94*shelter)*(1.-.50*underEye);
