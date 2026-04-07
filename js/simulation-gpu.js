/**
 * Particle Life GPU simulation (Fluid-style: textures + fragment shader).
 * Uses ping-pong position/velocity textures; one fragment per particle.
 * WebGL2 required. Max particles capped for shader loop limits (4096).
 */
function ParticleSimulationGPU(gl, options) {
  options = options || {};
  var regionWidth = options.regionWidth || 2560;
  var regionHeight = options.regionHeight || 1440;
  var cap = Math.min(options.particleCount || 1200, 4096);
  var maxP = Math.min(options.maxParticles != null ? options.maxParticles : 4096, 4096);
  maxP = Math.max(maxP, cap);
  var nTypes = Math.max(1, Math.min(10, options.particleTypes || 5));
  var seed = options.seed != null ? options.seed : (Math.random() * 65536) | 0;

  this.gl = gl;
  this.regionSize = [regionWidth, regionHeight];
  this.cap = cap;
  this.particleCount = cap;
  this._maxParticles = maxP;
  this.particleTypes = nTypes;
  this.dampening = options.dampening != null ? options.dampening : 0.85;
  this.repulsionRadius = options.repulsionRadius != null ? options.repulsionRadius : 20;
  this.interactionRadius = options.interactionRadius != null ? options.interactionRadius : 60;
  this.densityLimit = options.densityLimit != null ? options.densityLimit : 60;
  this.particleRadius = options.particleRadius != null ? options.particleRadius : 2;

  this.forces = new Float32Array(100);
  this.colors = new Float32Array(40);
  var defaultColors = [0,1,1,1, 1,0,0,1, 0,1,0,1, 1,0,1,1, 1,1,0,1, 0,0,1,1, 1,0.5,0,1, 0.5,0,1,1, 0,1,0.5,1, 1,1,1,1];
  for (var i = 0; i < 40; i++) this.colors[i] = defaultColors[i];

  this._random = function() {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  var w = maxP;
  var h = 1;
  function createTex(format, type) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format === gl.RGBA ? gl.RGBA : gl.RED, type || gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  this.texPosVelA = createTex(gl.RGBA32F, gl.FLOAT);
  this.texPosVelB = createTex(gl.RGBA32F, gl.FLOAT);
  this.texType = createTex(gl.R32F, gl.FLOAT);
  this.texForce = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, this.texForce);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 10, 10, 0, gl.RED, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  this.fbo = gl.createFramebuffer();
  this.readPosVel = this.texPosVelA;
  this.writePosVel = this.texPosVelB;

  var physicsVS = [
    '#version 300 es',
    'in vec2 a_quad;',
    'out vec2 v_uv;',
    'void main() { gl_Position = vec4(a_quad, 0.0, 1.0); v_uv = a_quad * 0.5 + 0.5; }'
  ].join('\n');
  var physicsFS = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 v_uv;',
    'uniform sampler2D u_posVel;',
    'uniform sampler2D u_type;',
    'uniform sampler2D u_force;',
    'uniform vec2 u_region;',
    'uniform float u_dt;',
    'uniform float u_damp;',
    'uniform float u_repR;',
    'uniform float u_interR;',
    'uniform float u_densityLimit;',
    'uniform float u_particleCount;',
    'uniform float u_particleTypes;',
    'out vec4 outPosVel;',
    'float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'void main() {',
    '  float i = floor(v_uv.x * u_particleCount);',
    '  if (i >= u_particleCount) discard;',
    '  vec2 uv = (i + 0.5) / u_particleCount;',
    '  uv.y = 0.5;',
    '  vec4 me = texture(u_posVel, uv);',
    '  vec2 pos_a = me.xy;',
    '  vec2 vel_a = me.zw;',
    '  float type_a = texture(u_type, uv).r;',
    '  int ta = int(type_a);',
    '  vec2 total_force = vec2(0.0);',
    '  float local_density = 0.0;',
    '  float max_r_sq = u_interR * u_interR;',
    '  float width = u_interR - u_repR;',
    '  float mid = (u_repR + u_interR) * 0.5;',
    '  for (float j = 0.0; j < u_particleCount; j += 1.0) {',
    '    if (j == i) continue;',
    '    vec2 uvj = (j + 0.5) / u_particleCount; uvj.y = 0.5;',
    '    vec2 pos_b = texture(u_posVel, uvj).xy;',
    '    vec2 delta = pos_a - pos_b;',
    '    delta.x -= round(delta.x / u_region.x) * u_region.x;',
    '    delta.y -= round(delta.y / u_region.y) * u_region.y;',
    '    float dist_sq = dot(delta, delta);',
    '    if (dist_sq > max_r_sq) continue;',
    '    float dist = sqrt(dist_sq);',
    '    float type_b = texture(u_type, uvj).r;',
    '    int tb = int(type_b);',
    '    float att = texelFetch(u_force, ivec2(tb, ta), 0).r;',
    '    if (ta == tb) local_density += 1.0 - dist / u_interR;',
    '    else local_density += (1.0 - dist / u_interR) * 0.5;',
    '  }',
    '  float density_factor = 1.0 - min(max(0.0, local_density - u_densityLimit), 1.005);',
    '  for (float j = 0.0; j < u_particleCount; j += 1.0) {',
    '    if (j == i) continue;',
    '    vec2 uvj = (j + 0.5) / u_particleCount; uvj.y = 0.5;',
    '    vec2 pos_b = texture(u_posVel, uvj).xy;',
    '    vec2 delta = pos_a - pos_b;',
    '    delta.x -= round(delta.x / u_region.x) * u_region.x;',
    '    delta.y -= round(delta.y / u_region.y) * u_region.y;',
    '    float dist_sq = dot(delta, delta);',
    '    if (dist_sq > max_r_sq) continue;',
    '    float dist = max(sqrt(dist_sq), 1e-6);',
    '    float type_b = texture(u_type, uvj).r;',
    '    int tb = int(type_b);',
    '    float att = texelFetch(u_force, ivec2(tb, ta), 0).r;',
    '    if (att > 0.0) att *= density_factor;',
    '    vec2 normal = delta / dist;',
    '    float force;',
    '    if (dist < u_repR) force = (dist / u_repR - 1.0) * 2.0;',
    '    else force = att * (1.0 - abs(dist - mid) / (width * 0.5));',
    '    total_force += normal * force * -50.0;',
    '  }',
    '  float len_sq = dot(total_force, total_force);',
    '  if (len_sq > 10000.0) total_force = normalize(total_force) * 100.0;',
    '  vel_a += total_force * u_dt * 5.0;',
    '  vel_a *= u_damp;',
    '  pos_a += vel_a * u_dt * 5.0;',
    '  pos_a = mod(pos_a + u_region, u_region);',
    '  outPosVel = vec4(pos_a, vel_a);',
    '}'
  ].join('\n');

  var qv = new Float32Array([-1,-1, -1,1, 1,-1, 1,1]);
  this.quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, qv, gl.STATIC_DRAW);

  this.physicsProgram = this._createProgram(physicsVS, physicsFS);
  this.physicsAttrQuad = gl.getAttribLocation(this.physicsProgram, 'a_quad');
  this.uPosVel = gl.getUniformLocation(this.physicsProgram, 'u_posVel');
  this.uType = gl.getUniformLocation(this.physicsProgram, 'u_type');
  this.uForce = gl.getUniformLocation(this.physicsProgram, 'u_force');
  this.uRegion = gl.getUniformLocation(this.physicsProgram, 'u_region');
  this.uDt = gl.getUniformLocation(this.physicsProgram, 'u_dt');
  this.uDamp = gl.getUniformLocation(this.physicsProgram, 'u_damp');
  this.uRepR = gl.getUniformLocation(this.physicsProgram, 'u_repR');
  this.uInterR = gl.getUniformLocation(this.physicsProgram, 'u_interR');
  this.uDensityLimit = gl.getUniformLocation(this.physicsProgram, 'u_densityLimit');
  this.uParticleCount = gl.getUniformLocation(this.physicsProgram, 'u_particleCount');
  this.uParticleTypes = gl.getUniformLocation(this.physicsProgram, 'u_particleTypes');

  this.reset(options.resetForces !== false, options.resetColors === true);
}

ParticleSimulationGPU.prototype._createProgram = function(vsSrc, fsSrc) {
  var gl = this.gl;
  var vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    console.error('GPU Physics VS', gl.getShaderInfoLog(vs));
    return null;
  }
  var fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    console.error('GPU Physics FS', gl.getShaderInfoLog(fs));
    return null;
  }
  var p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(p));
    return null;
  }
  return p;
};

ParticleSimulationGPU.prototype.reset = function(resetForces, resetColors, enabledTypeIndices) {
  var gl = this.gl;
  this.particleCount = this.cap;
  var n = this.particleCount;
  var maxP = this._maxParticles;
  var nTypes = this.particleTypes;
  var rx = this.regionSize[0];
  var ry = this.regionSize[1];
  var rnd = this._random.bind(this);
  var typeList = enabledTypeIndices && enabledTypeIndices.length > 0 ? enabledTypeIndices : (function () { var a = []; for (var i = 0; i < nTypes; i++) a.push(i); return a; })();

  var posVel = new Float32Array(maxP * 4);
  var typeData = new Float32Array(maxP);
  for (var i = 0; i < n; i++) {
    posVel[i*4] = rnd() * rx;
    posVel[i*4+1] = rnd() * ry;
    posVel[i*4+2] = 0;
    posVel[i*4+3] = 0;
    typeData[i] = typeList[(rnd() * typeList.length) | 0];
  }
  gl.bindTexture(gl.TEXTURE_2D, this.texPosVelA);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, maxP, 1, 0, gl.RGBA, gl.FLOAT, posVel);
  gl.bindTexture(gl.TEXTURE_2D, this.texPosVelB);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, maxP, 1, 0, gl.RGBA, gl.FLOAT, posVel);
  gl.bindTexture(gl.TEXTURE_2D, this.texType);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, maxP, 1, 0, gl.RED, gl.FLOAT, typeData);

  if (resetForces) {
    for (var i = 0; i < nTypes * nTypes; i++) this.forces[i] = rnd() * 2 - 1;
  }
  if (resetColors) {
    var def = [0,1,1,1, 1,0,0,1, 0,1,0,1, 1,0,1,1, 1,1,0,1, 0,0,1,1, 1,0.5,0,1, 0.5,0,1,1, 0,1,0.5,1, 1,1,1,1];
    for (var i = 0; i < nTypes * 4; i++) this.colors[i] = def[i];
  }
  gl.bindTexture(gl.TEXTURE_2D, this.texForce);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 10, 10, 0, gl.RED, gl.FLOAT, this.forces);
  this.readPosVel = this.texPosVelA;
  this.writePosVel = this.texPosVelB;
};

ParticleSimulationGPU.prototype.step = function(dt) {
  var gl = this.gl;
  dt = Math.min(dt * 5, 0.5);
  gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.writePosVel, 0);
  gl.viewport(0, 0, this.particleCount, 1);
  gl.useProgram(this.physicsProgram);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, this.readPosVel);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, this.texType);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, this.texForce);
  gl.uniform1i(this.uPosVel, 0);
  gl.uniform1i(this.uType, 1);
  gl.uniform1i(this.uForce, 2);
  gl.uniform2fv(this.uRegion, this.regionSize);
  gl.uniform1f(this.uDt, dt);
  gl.uniform1f(this.uDamp, this.dampening);
  gl.uniform1f(this.uRepR, this.repulsionRadius);
  gl.uniform1f(this.uInterR, this.interactionRadius);
  gl.uniform1f(this.uDensityLimit, this.densityLimit);
  gl.uniform1f(this.uParticleCount, this.particleCount);
  gl.uniform1f(this.uParticleTypes, this.particleTypes);
  gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
  gl.enableVertexAttribArray(this.physicsAttrQuad);
  gl.vertexAttribPointer(this.physicsAttrQuad, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disableVertexAttribArray(this.physicsAttrQuad);

  var swap = this.readPosVel;
  this.readPosVel = this.writePosVel;
  this.writePosVel = swap;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
};

ParticleSimulationGPU.prototype.getPositionTexture = function() {
  return this.readPosVel;
};
ParticleSimulationGPU.prototype.getTypeTexture = function() {
  return this.texType;
};

ParticleSimulationGPU.prototype.uploadForces = function() {
  var gl = this.gl;
  gl.bindTexture(gl.TEXTURE_2D, this.texForce);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 10, 10, 0, gl.RED, gl.FLOAT, this.forces);
};

ParticleSimulationGPU.prototype.injectCluster = function(cx, cy, radius, count, typeIndices) {
  if (!typeIndices || typeIndices.length === 0) return;
  var gl = this.gl;
  var maxP = this._maxParticles;
  var room = maxP - this.particleCount;
  count = Math.min(count, Math.max(0, room));
  if (count <= 0) return;
  var rx = this.regionSize[0];
  var ry = this.regionSize[1];
  var posVelData = new Float32Array(maxP * 4);
  var typeData = new Float32Array(maxP);
  gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.readPosVel, 0);
  gl.readPixels(0, 0, maxP, 1, gl.RGBA, gl.FLOAT, posVelData);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texType, 0);
  gl.readPixels(0, 0, maxP, 1, gl.RED, gl.FLOAT, typeData);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  for (var k = 0; k < count; k++) {
    var i = this.particleCount + k;
    var angle = Math.random() * Math.PI * 2;
    var r = Math.sqrt(Math.random()) * radius;
    var px = (cx + Math.cos(angle) * r + rx) % rx;
    var py = (cy + Math.sin(angle) * r + ry) % ry;
    if (px < 0) px += rx;
    if (py < 0) py += ry;
    posVelData[i * 4] = px;
    posVelData[i * 4 + 1] = py;
    posVelData[i * 4 + 2] = 0;
    posVelData[i * 4 + 3] = 0;
    typeData[i] = typeIndices[(Math.random() * typeIndices.length) | 0];
  }
  this.particleCount += count;
  gl.bindTexture(gl.TEXTURE_2D, this.texPosVelA);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, maxP, 1, 0, gl.RGBA, gl.FLOAT, posVelData);
  gl.bindTexture(gl.TEXTURE_2D, this.texPosVelB);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, maxP, 1, 0, gl.RGBA, gl.FLOAT, posVelData);
  gl.bindTexture(gl.TEXTURE_2D, this.texType);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, maxP, 1, 0, gl.RED, gl.FLOAT, typeData);
  this.readPosVel = this.texPosVelA;
  this.writePosVel = this.texPosVelB;
};
