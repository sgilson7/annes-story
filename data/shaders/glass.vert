#version 300 es
// The monitor's glass in the room, showing the world's picture (T13).
in vec3 a_pos;
in vec2 a_uv;
uniform mat4 u_vp;
uniform float u_one;
uniform float u_bias;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_vp * vec4(a_pos / u_one, 1.0);
  gl_Position.z -= u_bias * gl_Position.w;
}
