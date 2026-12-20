// Under the sampling limit the mean slope is zero. Transfer the small
// unresolved specular contribution to roughness as the stitches recede.
float loomVisible=1.-smoothstep(.34,.97,loomFoot);
float loomMid=1.-smoothstep(1.77,5.6,loomFoot);
float loomFiber=loomExposure*loomVisible;
float loomThread=loomSlub*loomMid;
float loomLuma=dot(surfaceAlbedo,vec3(.213,.715,.072));
float loomTone=loomFiber+mix(.85,.40,smoothstep(.045,.46,loomLuma))*loomThread;
float loomPattern=loomLight.y*(1.-smoothstep(.051,.17,loomLuma));
float loomRaised=loomPattern*smoothstep(.0058,.019,loomLuma);
float loomLift=.81*loomRaised-.086*loomPattern;
// The nap hides the ground weave at a grazing angle. The individual
// filaments will still return light, especially along a backlit edge.
float loomEdge=1.-min(1.,abs(dot(geometricNormalW,viewDirectionW)));
float loomPile=loomSurface.w*(1.+.22*loomThread);
float loomCavity=(.07+.13*loomSurface.w)*loomBasis.cavity;
surfaceAlbedo*=max(.51,1.+loomTone*loomSurface.y+loomLift-
                   loomPile*(.045+.25*loomEdge)-loomCavity);
loomDelta=loomSurface.z-.12*loomFiber-.112*loomThread-.06*loomRaised+
         .032*loomSurface.x*loomSurface.x*(1.-loomVisible);
normalW=normalize(normalW+loomSlope*(loomSurface.x*loomVisible));
