/**
 * WebGL2 renderer for Particle Life (point sprites).
 * Single draw call per frame; viewport resize handled.
 * contextOptions: optional { powerPreference: 'high-performance'|'low-power'|'default' }
 *   - high-performance: prefer discrete GPU (like Fluid_Project / desktop)
 *   - low-power: prefer integrated GPU (battery)
 */
function ParticleLifeRenderer(canvas, contextOptions) {
  this.canvas = canvas;
  var opts = Object.assign({ powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }, contextOptions || {});
  this.gl = canvas.getContext('webgl2', opts);
  if (!this.gl) {
    this.gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    this.isWebGL2 = false;
  } else {
    this.isWebGL2 = true;
  }
  if (!this.gl) return null;

  var gl = this.gl;
  var vsh = [
    '#version 300 es',
    'in vec2 in_pos;',
    'in float in_type;',
    'uniform vec2 u_regionSize;',
    'uniform float u_pointRadius;',
    'flat out int v_type;',
    'void main() {',
    '  float nx = (in_pos.x / u_regionSize.x) * 2.0 - 1.0;',
    '  float ny = 1.0 - (in_pos.y / u_regionSize.y) * 2.0;',
    '  gl_Position = vec4(nx, ny, 0.0, 1.0);',
    '  gl_PointSize = u_pointRadius;',
    '  v_type = int(in_type);',
    '}'
  ].join('\n');
  var fsh = [
    '#version 300 es',
    'precision mediump float;',
    'flat in int v_type;',
    'uniform vec4 u_colors[10];',
    'out vec4 fragColor;',
    'void main() { int t = clamp(v_type, 0, 9); fragColor = u_colors[t]; }'
  ].join('\n');

  if (!this.isWebGL2) {
    vsh = vsh.replace('#version 300 es\n', '').replace(/ in /g, ' attribute ').replace(/ in /g, ' varying ').replace(/flat out /g, 'varying ').replace(/out vec4 fragColor;/g, '').replace(/ in int /g, ' varying float ');
    fsh = fsh.replace('#version 300 es\n', '').replace('precision mediump float;', '').replace(/flat in /g, 'varying ').replace(/fragColor/g, 'gl_FragColor').replace(/out vec4 fragColor;/g, '');
  }

  var vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsh);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    console.error('VS', gl.getShaderInfoLog(vs));
    return null;
  }
  var fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsh);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    console.error('FS', gl.getShaderInfoLog(fs));
    return null;
  }
  this.program = gl.createProgram();
  gl.attachShader(this.program, vs);
  gl.attachShader(this.program, fs);
  gl.linkProgram(this.program);
  if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(this.program));
    return null;
  }

  this.attrPos = gl.getAttribLocation(this.program, 'in_pos');
  this.attrType = gl.getAttribLocation(this.program, 'in_type');
  this.uRegionSize = gl.getUniformLocation(this.program, 'u_regionSize');
  this.uPointRadius = gl.getUniformLocation(this.program, 'u_pointRadius');
  this.uColors = [];
  for (var i = 0; i < 10; i++)
    this.uColors[i] = gl.getUniformLocation(this.program, 'u_colors[' + i + ']');

  this.vbo = gl.createBuffer();
  this.vao = null;
  if (this.isWebGL2 && gl.createVertexArray) {
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
  gl.bufferData(gl.ARRAY_BUFFER, 25000 * 3 * 4, gl.DYNAMIC_DRAW);
  gl.vertexAttribPointer(this.attrPos, 2, gl.FLOAT, false, 12, 0);
  gl.enableVertexAttribArray(this.attrPos);
  gl.vertexAttribPointer(this.attrType, 1, gl.FLOAT, false, 12, 8);
  gl.enableVertexAttribArray(this.attrType);
  if (this.vao) gl.bindVertexArray(null);

  this.programGpu = null;
  if (this.isWebGL2) {
    var vshGpu = [
      '#version 300 es',
      'uniform sampler2D u_posVel;',
      'uniform sampler2D u_type;',
      'uniform vec2 u_regionSize;',
      'uniform float u_pointRadius;',
      'uniform float u_particleCount;',
      'flat out int v_type;',
      'void main() {',
      '  int id = gl_VertexID;',
      '  float idx = float(id);',
      '  vec2 uv = vec2((idx + 0.5) / u_particleCount, 0.5);',
      '  vec2 pos = texture(u_posVel, uv).xy;',
      '  float t = texture(u_type, uv).r;',
      '  v_type = int(t);',
      '  float nx = (pos.x / u_regionSize.x) * 2.0 - 1.0;',
      '  float ny = 1.0 - (pos.y / u_regionSize.y) * 2.0;',
      '  gl_Position = vec4(nx, ny, 0.0, 1.0);',
      '  gl_PointSize = u_pointRadius;',
      '}'
    ].join('\n');
    var vsG = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vsG, vshGpu);
    gl.compileShader(vsG);
    if (gl.getShaderParameter(vsG, gl.COMPILE_STATUS)) {
      var fsG = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fsG, fsh);
      gl.compileShader(fsG);
      if (gl.getShaderParameter(fsG, gl.COMPILE_STATUS)) {
        this.programGpu = gl.createProgram();
        gl.attachShader(this.programGpu, vsG);
        gl.attachShader(this.programGpu, fsG);
        gl.linkProgram(this.programGpu);
        if (gl.getProgramParameter(this.programGpu, gl.LINK_STATUS)) {
          this.uPosVelGpu = gl.getUniformLocation(this.programGpu, 'u_posVel');
          this.uTypeGpu = gl.getUniformLocation(this.programGpu, 'u_type');
          this.uRegionSizeGpu = gl.getUniformLocation(this.programGpu, 'u_regionSize');
          this.uPointRadiusGpu = gl.getUniformLocation(this.programGpu, 'u_pointRadius');
          this.uParticleCountGpu = gl.getUniformLocation(this.programGpu, 'u_particleCount');
          this.uColorsGpu = [];
          for (var i = 0; i < 10; i++)
            this.uColorsGpu[i] = gl.getUniformLocation(this.programGpu, 'u_colors[' + i + ']');
        } else { this.programGpu = null; }
      } else { this.programGpu = null; }
    }
  }

  return this;
}

ParticleLifeRenderer.prototype.resize = function () {
  var c = this.canvas;
  var w = c.clientWidth || c.width || 800;
  var h = c.clientHeight || c.height || 600;
  w = Math.max(1, w);
  h = Math.max(1, h);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
    this.gl.viewport(0, 0, w, h);
  }
};

ParticleLifeRenderer.prototype.draw = function (sim) {
  var gl = this.gl;
  gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  gl.clearColor(0.12, 0.13, 0.15, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  var data = sim.getVertexData();
  gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);

  gl.useProgram(this.program);
  gl.uniform2fv(this.uRegionSize, sim.regionSize);
  gl.uniform1f(this.uPointRadius, sim.particleRadius);
  for (var i = 0; i < 10; i++) {
    var c = sim.colors;
    gl.uniform4f(this.uColors[i], c[i*4] || 0, c[i*4+1] || 0, c[i*4+2] || 0, c[i*4+3] != null ? c[i*4+3] : 1);
  }

  if (this.vao) gl.bindVertexArray(this.vao);
  gl.drawArrays(gl.POINTS, 0, sim.particleCount);
  if (this.vao) gl.bindVertexArray(null);
};

ParticleLifeRenderer.prototype.drawFromGPU = function (simGpu) {
  var gl = this.gl;
  if (!this.programGpu) return;
  gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  gl.clearColor(0.12, 0.13, 0.15, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(this.programGpu);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, simGpu.getPositionTexture());
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, simGpu.getTypeTexture());
  gl.uniform1i(this.uPosVelGpu, 0);
  gl.uniform1i(this.uTypeGpu, 1);
  gl.uniform2fv(this.uRegionSizeGpu, simGpu.regionSize);
  gl.uniform1f(this.uPointRadiusGpu, simGpu.particleRadius);
  gl.uniform1f(this.uParticleCountGpu, simGpu.particleCount);
  for (var i = 0; i < 10; i++) {
    var c = simGpu.colors;
    gl.uniform4f(this.uColorsGpu[i], c[i*4]||0, c[i*4+1]||0, c[i*4+2]||0, c[i*4+3]!=null?c[i*4+3]:1);
  }
  gl.drawArrays(gl.POINTS, 0, simGpu.particleCount);
};
