// Skin warmth is already baked into the opaque vertex colours. Only the
// transmitted component is absorbed on longer paths through the stocking.
float loomCos=max(.03,1.-loomEdge);
float loomPath=inversesqrt(.048+.952*loomCos*loomCos)-1.;
vec3 loomYarn=min(surfaceAlbedo,vec3(.011,.010,.0145));
surfaceAlbedo=mix(loomYarn,surfaceAlbedo,exp(-1.42*loomPath));
