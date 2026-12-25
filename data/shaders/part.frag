#version 300 es
// Flat light per facet, as view.rs lights it: the facet's normal from the
// slopes of its position, turned toward the eye; ambient plus diffuse times
// the light that falls on it, in percent. Plain parts and outlines aren't lit.
precision highp float;
in vec3 v_pos;
in vec4 v_col;
uniform vec3 u_eye;
uniform vec3 u_light;
uniform float u_one;
uniform float u_ambient;
uniform float u_diffuse;
uniform float u_pct;
uniform float u_lit;
out vec4 o;
void main() {
  vec3 n = normalize(cross(dFdx(v_pos), dFdy(v_pos)));
  if (dot(n, u_eye / u_one - v_pos) < 0.0) {
    n = -n;
  }
  float k = (u_ambient + u_diffuse * max(dot(n, u_light / u_one), 0.0)) / u_pct;
  o = vec4(mix(v_col.rgb, v_col.rgb * k, u_lit), v_col.a);
}
