/* Envisage: draws the swarm on the GPU.
 *
 * The 2D canvas slows down badly past a few thousand dots, because every dot is its own drawing
 * command. Here all the dots of one kind go to the GPU as a single list and are drawn in one call.
 *
 * createRenderer(canvas) returns null when WebGL 2 isn't available; app.js then draws in 2D instead.
 * Usage each frame: begin(), then push() any number of shapes and flush() them with a kind and a blend.
 */
window.createRenderer = (canvas) => {
  'use strict';

  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;

  // One shape = one rectangle: centre (2), half size (2), direction (2), colour (4), atlas cell (2)
  const FLOATS = 12;
  const KINDS = { dash: 0, sprite: 1, glow: 2 };

  const VERT = `#version 300 es
    layout(location=0) in vec2 corner;
    layout(location=1) in vec2 centre;
    layout(location=2) in vec2 halfSize;
    layout(location=3) in vec2 dir;
    layout(location=4) in vec4 colour;
    layout(location=5) in vec2 cell;
    uniform vec2 view;
    uniform vec2 grid;
    uniform float pad;
    out vec2 local;
    flat out vec2 size;
    flat out vec4 tint;
    out vec2 uv;
    void main() {
      local = corner * (halfSize + pad);
      size = halfSize;
      tint = colour;
      uv = (cell + corner * 0.5 + 0.5) / grid;
      vec2 p = centre + vec2(local.x * dir.x - local.y * dir.y, local.x * dir.y + local.y * dir.x);
      gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
    }`;

  // Colours leave the shader premultiplied by their opacity, which is what the blend modes below expect
  const FRAG = `#version 300 es
    precision highp float;
    in vec2 local;
    flat in vec2 size;
    flat in vec4 tint;
    in vec2 uv;
    uniform int kind;
    uniform float dpr;
    uniform sampler2D atlas;
    out vec4 colour;
    void main() {
      if (kind == 0) {          // a pencil dash: distance to a round-ended line, with a one-pixel soft edge
        float r = size.y;
        float d = length(vec2(max(abs(local.x) - (size.x - r), 0.0), local.y)) - r;
        colour = vec4(tint.rgb, 1.0) * tint.a * clamp(0.5 - d * dpr, 0.0, 1.0);
      } else if (kind == 1) {   // a halo or an asteroid, cut from a pre-drawn sheet
        colour = texture(atlas, uv) * tint.a;
      } else {                  // a round light that fades to nothing at its edge
        colour = vec4(tint.rgb, 1.0) * tint.a * max(0.0, 1.0 - length(local / size));
      }
    }`;

  const BLENDS = {
    over: () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA),
    screen: () => gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA),
    lighter: () => gl.blendFunc(gl.ONE, gl.ONE),
  };

  let uniforms, shapes, sheets = [], textures = [];
  let data = new Float32Array(FLOATS * 4096), count = 0;
  let layer = null, view = [1, 1];

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function upload() {
    textures = sheets.map(({ image }) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);                    // smaller copies, so shrunken sprites stay smooth
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
  }

  function setup() {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    gl.useProgram(program);
    uniforms = Object.fromEntries(['view', 'grid', 'pad', 'kind', 'dpr'].map((n) => [n, gl.getUniformLocation(program, n)]));

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    shapes = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, shapes);
    let offset = 0;
    [2, 2, 2, 4, 2].forEach((n, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(i + 1, 1);                    // step once per shape, not once per corner
      offset += n * 4;
    });
    gl.enable(gl.BLEND);
    layer = null;
    upload();
  }

  // An off-screen sheet the size of the canvas, for shapes whose overlaps shouldn't add up
  function makeLayer() {
    if (layer) { gl.deleteTexture(layer.texture); gl.deleteFramebuffer(layer.target); }
    layer = { w: canvas.width, h: canvas.height, texture: gl.createTexture(), target: gl.createFramebuffer() };
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, layer.w, layer.h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer.texture, 0);
  }

  function drawShapes() {
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * FLOATS), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    count = 0;
  }

  // The GPU can drop everything (driver reset, laptop switching graphics cards): rebuild when it comes back
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', setup);
  setup();

  return {
    // sprite sheets: [{ image, cols, rows }], referred to by position in flush()
    setSheets(list) { sheets = list; upload(); },

    begin(w, h, dpr) {
      count = 0; view = [w, h];
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uniforms.view, w, h);
      gl.uniform1f(uniforms.dpr, dpr);
    },

    // a rectangle centred on x, y (CSS pixels), turned so its long side points along (dx, dy)
    push(x, y, halfW, halfH, dx, dy, r, g, b, a, col, row) {
      let i = count++ * FLOATS;
      if (i + FLOATS > data.length) { const bigger = new Float32Array(data.length * 2); bigger.set(data); data = bigger; }
      data[i++] = x; data[i++] = y; data[i++] = halfW; data[i++] = halfH; data[i++] = dx; data[i++] = dy;
      data[i++] = r; data[i++] = g; data[i++] = b; data[i++] = a; data[i++] = col; data[i] = row;
    },

    // draw everything pushed since the last flush
    flush(kind, blend, sheet) {
      if (!count) return;
      BLENDS[blend]();
      gl.uniform1i(uniforms.kind, KINDS[kind]);
      gl.uniform1f(uniforms.pad, kind === 'dash' ? 1 : 0);   // room for the soft edge
      if (kind === 'sprite') {
        gl.bindTexture(gl.TEXTURE_2D, textures[sheet]);
        gl.uniform2f(uniforms.grid, sheets[sheet].cols, sheets[sheet].rows);
      }
      drawShapes();
    },

    // draw the pushed dashes as one flat layer: where they overlap the strongest one wins, so a faint
    // line stays faint however many dashes it is made of. They must all share one colour.
    flushFlat() {
      if (!count) return;
      if (!layer || layer.w !== canvas.width || layer.h !== canvas.height) makeLayer();
      gl.bindTexture(gl.TEXTURE_2D, textures[0]);          // let go of the layer: it can't be read while drawn to
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.target);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.MAX);
      gl.uniform1i(uniforms.kind, KINDS.dash);
      gl.uniform1f(uniforms.pad, 1);
      drawShapes();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.blendEquation(gl.FUNC_ADD);
      BLENDS.over();
      gl.uniform1i(uniforms.kind, KINDS.sprite);
      gl.uniform1f(uniforms.pad, 0);
      gl.uniform2f(uniforms.grid, 1, 1);
      gl.bindTexture(gl.TEXTURE_2D, layer.texture);
      const [w, h] = view;
      this.push(w / 2, h / 2, w / 2, -h / 2, 1, 0, 1, 1, 1, 1, 0, 0);   // upside down: off-screen sheets start at the bottom
      drawShapes();
    },
  };
};
