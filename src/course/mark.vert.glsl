uniform vec4 goal;
uniform vec2 runner;
uniform vec4 pulse;
uniform vec4 params;
varying vec2 p;
varying float part;
varying float span;

void main() {
  // One draw for a ground trail, its target, a floating crest and a contact echo.
  part = position.z;
  p = position.xy;
  vec3 world;
  span = length(goal.xy - runner);
  if (part < .5) {
    vec2 along = (goal.xy - runner) / max(.001, span);
    vec2 q = vec2(-along.y, along.x) * p.x * .204;
    p.y = (.5 + .5 * p.y) * span;
    q += runner + along * p.y;
    world = vec3(q.x, .006, q.y);
  } else if (part < 1.5) {
    p *= 1.27;
    vec2 q = goal.xy + p * goal.z;
    world = vec3(q.x, .0075, q.y);
  } else if (part < 2.5) {
    vec2 right = vec2(viewMatrix[0].x,viewMatrix[2].x);
    vec2 q = goal.xy + right * (.17 * p.x);
    world = vec3(q.x, .35 + .31 * p.y + .038 * sin(2.5 * params.x), q.y);
  } else {
    p *= 1.62;
    vec2 q = pulse.xy + p * pulse.z;
    world = vec3(q.x, .009, q.y);
    if (pulse.w >= 1.) world = vec3(0.);
  }
  // Keep the floor reflection free of a duplicate gameplay overlay.
  gl_Position = cameraPosition.y < 0. ? vec4(2.,2.,2.,1.) : projectionMatrix * viewMatrix * vec4(world,1.);
}
