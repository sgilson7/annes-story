#version 300 es
// One part of a model (T13): the unit mesh, placed by the core's columns and
// translation, all Q16 integers. The camera matrix is Q16 too; the scale
// cancels in the divide by w. A later instance wins a tie in depth by u_bias.
in vec3 a_pos;
in vec4 a_head;
in vec4 a_col;
in vec3 a_c0;
in vec3 a_c1;
in vec3 a_c2;
in vec3 a_t;
uniform mat4 u_vp;
uniform float u_one;
uniform float u_byte;
uniform float u_bias;
out vec3 v_pos;
out vec4 v_col;
void main() {
  vec3 p = a_pos / u_one;
  vec3 w = (a_c0 * p.x + a_c1 * p.y + a_c2 * p.z + a_t) / u_one;
  v_pos = w;
  v_col = a_col / u_byte;
  gl_Position = u_vp * vec4(w, 1.0);
  gl_Position.z -= a_head.w * u_bias * gl_Position.w;
}
