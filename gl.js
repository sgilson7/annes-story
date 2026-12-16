// The WebGL path (T13, T14). The core says where every part of every model
// is (`scene3d`, plain numbers); the graphics card projects, lights and
// sorts them. The world is drawn into a picture that the monitor's glass
// shows, so the move from the hands to the game is one camera move. No
// number here is a rule: sizes, offsets and passes come from `gl_setup`.

// A WebGL 2 context, and whether the browser calls it fast: "fast" (no
// major performance caveat), "slow" (only with one: software drawing), or
// "none".
export function context(canvas) {
  const opts = { antialias: true, depth: true, alpha: true };
  const fast = canvas.getContext("webgl2", { ...opts, failIfMajorPerformanceCaveat: true });
  if (fast) return { gl: fast, kind: "fast" };
  const slow = canvas.getContext("webgl2", opts);
  return slow ? { gl: slow, kind: "slow" } : { gl: null, kind: "none" };
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ].forEach(([kind, src]) => {
    const s = gl.createShader(kind);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

function uniforms(gl, p, names) {
  const u = {};
  names.forEach((n) => (u[n] = gl.getUniformLocation(p, n)));
  return u;
}

// A picture `w` by `h` that the world is drawn into: drawn smooth-edged in
// `draw`, then copied into `tex`, which the glass shows.
function target(gl, w, h) {
  const samples = gl.getParameter(gl.MAX_SAMPLES);
  const draw = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, draw);
  [
    [gl.RGBA8, gl.COLOR_ATTACHMENT0],
    [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
  ].forEach(([format, at]) => {
    const rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, rb);
  });
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const copy = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, copy);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { draw, copy, tex };
}

// Everything the path keeps between frames: programs, the meshes, one
// buffer for the frame's numbers, the world's picture. Nothing is made per
// frame but the core's own array.
export function renderer(gl, setup, shaders) {
  const part = program(gl, shaders.part_vert, shaders.part_frag);
  const glass = program(gl, shaders.glass_vert, shaders.glass_frag);
  const pu = uniforms(gl, part, [
    "u_vp", "u_one", "u_byte", "u_bias", "u_eye", "u_light", "u_ambient", "u_diffuse", "u_pct", "u_lit",
  ]);
  const gu = uniforms(gl, glass, ["u_vp", "u_one", "u_bias", "u_tex"]);
  const B = Int32Array.BYTES_PER_ELEMENT;
  const strideB = setup.stride * B;
  const R = setup.room;
  const W = setup.world;
  const P = setup.passes;
  const gf = setup.group_fields;
  const frameBuf = gl.createBuffer();
  let held = 0;
  const attrs = setup.attrs.map((a) => ({ ...a, loc: gl.getAttribLocation(part, a.name) }));
  const posAt = gl.getAttribLocation(part, "a_pos");
  const meshes = setup.meshes.map((m) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Int32Array(m), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(posAt);
    gl.vertexAttribPointer(posAt, setup.pos_size, gl.INT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
    attrs.forEach((a) => {
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribDivisor(a.loc, 1);
    });
    return { vao, count: m.length / setup.pos_size };
  });
  // the glass: its corners come from the frame's numbers, its picture's
  // corners from the setup
  const glassVao = gl.createVertexArray();
  gl.bindVertexArray(glassVao);
  const gPos = gl.getAttribLocation(glass, "a_pos");
  const gUv = gl.getAttribLocation(glass, "a_uv");
  gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
  gl.enableVertexAttribArray(gPos);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(setup.glass_uv), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gUv);
  gl.vertexAttribPointer(gUv, setup.glass_uv.length / setup.glass_n, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const world = target(gl, W.w, W.h);
  // the head's fields, kept as floats for the uniforms
  const keep = {};
  Object.entries(setup.head).forEach(([k, [, n]]) => (keep[k] = new Float32Array(n)));
  const pick = (d, k) => {
    const [o, n] = setup.head[k];
    keep[k].set(d.subarray(o, o + n));
    return keep[k];
  };
  const at = (d, k) => d[setup.head[k][0]];
  const looks = {};
  [
    ["room", R],
    ["world", W],
  ].forEach(([k, v]) => (looks[k] = { ...v, light: new Float32Array(v.light) }));
  const bias = setup.bias[0] / setup.bias[1];

  gl.useProgram(part);
  gl.uniform1f(pu.u_one, setup.one);
  gl.uniform1f(pu.u_byte, setup.byte);
  gl.uniform1f(pu.u_bias, bias);
  gl.uniform1f(pu.u_pct, setup.pct);
  gl.useProgram(glass);
  gl.uniform1f(gu.u_one, setup.one);
  gl.uniform1i(gu.u_tex, 0);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  function space(d, s, vp, eye, look) {
    gl.useProgram(part);
    gl.uniformMatrix4fv(pu.u_vp, false, pick(d, vp));
    gl.uniform3fv(pu.u_eye, pick(d, eye));
    gl.uniform3fv(pu.u_light, look.light);
    gl.uniform1f(pu.u_ambient, look.ambient);
    gl.uniform1f(pu.u_diffuse, look.diffuse);
    const groups = at(d, "groups");
    const first = setup.head_len;
    const inst = first + groups * setup.group_len;
    gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
    for (let k = 0; k < groups; k++) {
      const g = first + k * setup.group_len;
      if (d[g + gf.space] !== s) continue;
      const pass = d[g + gf.pass];
      const shadow = pass === P.shadow;
      gl.uniform1f(pu.u_lit, pass === P.lit ? 1 : 0);
      gl.cullFace(pass === P.ink ? gl.FRONT : gl.BACK);
      gl.depthMask(!shadow);
      if (shadow) gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
      const mesh = meshes[d[g + gf.mesh]];
      gl.bindVertexArray(mesh.vao);
      const base = (inst + d[g + gf.first] * setup.stride) * B;
      attrs.forEach((a) => gl.vertexAttribPointer(a.loc, a.size, gl.INT, false, strideB, base + a.at * B));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.count, d[g + gf.count]);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  function clear(colour) {
    gl.clearColor(...[...colour].map((v) => v / setup.byte), 1);
  }

  return {
    size: R,
    draw(d) {
      gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
      if (d.length > held) {
        gl.bufferData(gl.ARRAY_BUFFER, d.byteLength, gl.DYNAMIC_DRAW);
        held = d.length;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      // the world, into the glass's picture: sky, then the ground's rows
      gl.bindFramebuffer(gl.FRAMEBUFFER, world.draw);
      gl.viewport(0, 0, W.w, W.h);
      clear(pick(d, "sky"));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, W.w, at(d, "ground_rows"));
      clear(pick(d, "ground"));
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
      space(d, setup.spaces.world, "world_vp", "world_eye", looks.world);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, world.draw);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, world.copy);
      gl.blitFramebuffer(0, 0, W.w, W.h, 0, 0, W.w, W.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, world.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      // the room, then the glass in front of the monitor's own screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, R.w, R.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      space(d, setup.spaces.room, "room_vp", "room_eye", looks.room);
      gl.useProgram(glass);
      gl.uniformMatrix4fv(gu.u_vp, false, pick(d, "room_vp"));
      gl.uniform1f(gu.u_bias, (at(d, "instances") + 1) * bias);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(glassVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
      gl.vertexAttribPointer(gPos, setup.pos_size, gl.INT, false, 0, setup.head.glass[0] * B);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, world.tex);
      gl.drawArrays(gl.TRIANGLES, 0, setup.glass_n);
      gl.bindVertexArray(null);
    },
  };
}
