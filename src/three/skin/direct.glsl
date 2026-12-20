// Both surfaces meet at the neck in the same linear pigment and use the
// same two-scale reflectance. The shader runs on already-shadowed lights.
vec3 skinNormal;
float skinSpread;
vec3 skinTransmission;
float skinF0;
float skinFilm;
float skinGrazing;

// A shared bind-space grain bridges the two materials on the neck.
// The relief map and its mip chain already integrate subpixel features.
float neckGrain(vec4 sampleValue,float x) {
    float coverage=1.-.65*smoothstep(23.,38.,abs(x));
    return coverage*(.101*(2.*sampleValue.b-1.016)+.014*(2.*sampleValue.a-1.012));
}

void skinDirect(const in IncidentLight lamp, const in vec3 positionVS,
                const in vec3 N, const in vec3 V, const in vec3 coatN,
                const in PhysicalMaterial skin, inout ReflectedLight sum) {
    vec3 L=lamp.direction;
    float d=dot(skinNormal,L);
    // A broad cosine models the finite source. The longer red path also
    // carries warmth past the terminator on the cheek, ear and fingers.
    vec3 r=skinSpread*vec3(.54,.36,.289);
    vec3 cosine=(d+sqrt(d*d+r*r))/(1.+sqrt(1.+r*r));
    // The broad return trades head-on energy for light entering from the
    // adjacent surface, so turning away does not turn the skin grey.
    cosine=mix(cosine,vec3(.334,.313,.297),.231);
    vec3 H=normalize(L+V+vec3(.000001));
    float VH=saturate(dot(V,H));
    vec3 F=F_Schlick(skin.specularColor,skin.specularF90,VH);
    vec3 diffuse=cosine*BRDF_Lambert(skin.diffuseContribution)*(1.-F);
    float reverse=max(-d,0.)*(.31+.69*smoothstep(.0,.97,-dot(L,V)));
    // A cool window reflects from the warm room before reaching the dermis.
    // Leave the original source spectrum in the surface reflection.
    float cool=smoothstep(.10,.45,(lamp.color.b-lamp.color.r)/max(.0001,lamp.color.b));
    vec3 incident=mix(lamp.color,luminance(lamp.color)*vec3(1.056,1.006,.92),.53*cool);
    sum.directDiffuse+=incident*(diffuse+skinTransmission*reverse);
    float broad=1.-saturate(dot(skinNormal,H));
    float film=1.-saturate(dot(N,H));
    vec3 specular=BRDF_GGX(L,V,N,skin)*skin.multiScatteringCompensation;
    sum.directSpecular+=lamp.color*(saturate(dot(N,L))*specular+
        max(0.,d)*skinFilm*(.63*exp2(-22.*broad)+.43*exp2(-116.*film)));
}

#undef RE_Direct
#define RE_Direct skinDirect
