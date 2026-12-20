{
  // The exported portrait axes scale the globe about the gaze pivot.
  // Undo them for the optical calculation in the spinning eye's rest frame.
  mat3 eyeFrame = mat3(modelViewMatrix) * mat3(skinMatrix);
  vEyeView = transpose(eyeFrame) * -mvPosition.xyz * mm;
  vec2 cap = vGlobeMM.xy * .118;
  vCapNormal = eyeFrame * (vec3(cap, sqrt(max(.075, 1. - dot(cap,cap)))) * mm);

  // Express the posed point in the head's bind space. The lids stay
  // stationary when only the gaze joints turn, including in animation.
  mat4 headJoint = getBoneMatrix(eyeHead);
  vec3 offset = skinned.xyz - headJoint[3].xyz;
  vec2 axis2 = vec2(dot(headJoint[0].xyz,headJoint[0].xyz),
                    dot(headJoint[1].xyz,headJoint[1].xyz));
  vOrbitMM = vec2(dot(offset,headJoint[0].xyz),dot(offset,headJoint[1].xyz))
           * 1000. / axis2;
}
