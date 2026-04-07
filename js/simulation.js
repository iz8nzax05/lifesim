/**
 * Particle Life simulation in JS (Float32Array).
 * Same physics as Godot compute.glsl / Python simulation.py.
 */
function ParticleSimulation(options) {
  options = options || {};
  var rx = options.regionWidth || 2560;
  var ry = options.regionHeight || 1440;
  var cap = options.particleCount || 3000;
  var maxParticles = options.maxParticles != null ? Math.max(cap, options.maxParticles) : Math.max(cap, 25000);
  var nTypes = Math.max(1, Math.min(10, options.particleTypes || 5));
  var seed = options.seed != null ? options.seed : (Math.random() * 65536) | 0;

  this.regionSize = [rx, ry];
  this.cap = cap;
  this.particleCount = cap;
  this._maxParticles = maxParticles;
  this.particleTypes = nTypes;
  this.dampening = options.dampening != null ? options.dampening : 0.85;
  this.repulsionRadius = options.repulsionRadius != null ? options.repulsionRadius : 20;
  this.interactionRadius = options.interactionRadius != null ? options.interactionRadius : 60;
  this.densityLimit = options.densityLimit != null ? options.densityLimit : 60;
  this.particleRadius = options.particleRadius != null ? options.particleRadius : 2;

  this.positions = new Float32Array(maxParticles * 2);
  this.velocities = new Float32Array(maxParticles * 2);
  this.types = new Uint32Array(maxParticles);
  this.forces = new Float32Array(10 * 10);
  this.colors = new Float32Array(10 * 4);
  this._vertexBuffer = new Float32Array(maxParticles * 3);
  this._cellSize = 0;
  this._grid = [];
  this._gx = this._gy = 0;

  var defaultColors = [
    0, 1, 1, 1,  1, 0, 0, 1,  0, 1, 0, 1,  1, 0, 1, 1,  1, 1, 0, 1,
    0, 0, 1, 1,  1, 0.5, 0, 1,  0.5, 0, 1, 1,  0, 1, 0.5, 1,  1, 1, 1, 1
  ];
  for (var i = 0; i < 40; i++) this.colors[i] = defaultColors[i];

  this._random = function () {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  this.reset(options.resetForces !== false, options.resetColors === true);
}

var MAX_FORCE = 100;
var DT_SCALE = 5;

ParticleSimulation.prototype.reset = function (resetForces, resetColors, enabledTypeIndices) {
  this.particleCount = this.cap;
  var n = this.particleCount;
  var nTypes = this.particleTypes;
  var rx = this.regionSize[0];
  var ry = this.regionSize[1];
  var rnd = this._random.bind(this);
  var typeList = enabledTypeIndices && enabledTypeIndices.length > 0 ? enabledTypeIndices : (function () { var a = []; for (var i = 0; i < nTypes; i++) a.push(i); return a; })();

  for (var i = 0; i < n; i++) {
    this.positions[i * 2] = rnd() * rx;
    this.positions[i * 2 + 1] = rnd() * ry;
    this.velocities[i * 2] = 0;
    this.velocities[i * 2 + 1] = 0;
    this.types[i] = typeList[(rnd() * typeList.length) | 0];
  }

  if (resetForces) {
    for (var i = 0; i < nTypes * nTypes; i++)
      this.forces[i] = rnd() * 2 - 1;
  }
  if (resetColors) {
    var def = [0,1,1,1, 1,0,0,1, 0,1,0,1, 1,0,1,1, 1,1,0,1, 0,0,1,1, 1,0.5,0,1, 0.5,0,1,1, 0,1,0.5,1, 1,1,1,1];
    for (var i = 0; i < nTypes * 4; i++) this.colors[i] = def[i];
  }
};

ParticleSimulation.prototype.step = function (dt) {
  dt *= DT_SCALE;
  var n = this.particleCount;
  var nTypes = this.particleTypes;
  var pos = this.positions;
  var vel = this.velocities;
  var types = this.types;
  var forces = this.forces;
  var rx = this.regionSize[0];
  var ry = this.regionSize[1];
  var repR = this.repulsionRadius;
  var interR = this.interactionRadius;
  var maxRSq = interR * interR;
  var damp = this.dampening;
  var densityLimit = this.densityLimit;
  var width = interR - repR;
  var mid = (repR + interR) * 0.5;

  var cellSize = interR;
  var gx = Math.ceil(rx / cellSize) || 1;
  var gy = Math.ceil(ry / cellSize) || 1;
  var nc = gx * gy;
  if (this._cellSize !== cellSize || this._gx !== gx || this._gy !== gy) {
    this._cellSize = cellSize;
    this._gx = gx;
    this._gy = gy;
    this._grid.length = 0;
    for (var c = 0; c < nc; c++) this._grid.push([]);
  }
  var grid = this._grid;
  for (var c = 0; c < nc; c++) grid[c].length = 0;
  for (var i = 0; i < n; i++) {
    var cx = ((pos[i * 2] / cellSize) | 0) % gx;
    var cy = ((pos[i * 2 + 1] / cellSize) | 0) % gy;
    if (cx < 0) cx += gx;
    if (cy < 0) cy += gy;
    grid[cx * gy + cy].push(i);
  }

  for (var i = 0; i < n; i++) {
    var px = pos[i * 2];
    var py = pos[i * 2 + 1];
    var vx = vel[i * 2];
    var vy = vel[i * 2 + 1];
    var ta = types[i];
    var fx = 0, fy = 0;
    var localDensity = 0;

    var cx0 = ((px / cellSize) | 0) % gx;
    var cy0 = ((py / cellSize) | 0) % gy;
    if (cx0 < 0) cx0 += gx;
    if (cy0 < 0) cy0 += gy;
    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        var cx = (cx0 + dx + gx) % gx;
        var cy = (cy0 + dy + gy) % gy;
        var cell = grid[cx * gy + cy];
        for (var k = 0; k < cell.length; k++) {
          var j = cell[k];
          if (i === j) continue;
          var ddx = px - pos[j * 2];
          var ddy = py - pos[j * 2 + 1];
          ddx -= Math.round(ddx / rx) * rx;
          ddy -= Math.round(ddy / ry) * ry;
          var distSq = ddx * ddx + ddy * ddy;
          if (distSq > maxRSq) continue;
          var dist = Math.sqrt(distSq) || 1e-10;
          if (ta === types[j])
            localDensity += 1 - dist / interR;
          else
            localDensity += (1 - dist / interR) * 0.5;
        }
      }
    }
    var densityFactor = 1 - Math.min(Math.max(0, localDensity - densityLimit), 1.005);

    for (var dx = -1; dx <= 1; dx++) {
      for (var dy = -1; dy <= 1; dy++) {
        var cx = (cx0 + dx + gx) % gx;
        var cy = (cy0 + dy + gy) % gy;
        var cell = grid[cx * gy + cy];
        for (var k = 0; k < cell.length; k++) {
          var j = cell[k];
          if (i === j) continue;
          var ddx = px - pos[j * 2];
          var ddy = py - pos[j * 2 + 1];
          ddx -= Math.round(ddx / rx) * rx;
          ddy -= Math.round(ddy / ry) * ry;
          var distSq = ddx * ddx + ddy * ddy;
          if (distSq > maxRSq) continue;
          var dist = Math.sqrt(distSq) || 1e-10;
          var tb = types[j];
          var att = forces[ta + tb * 10];
          if (att > 0) att *= densityFactor;
          var force;
          if (dist < repR)
            force = (dist / repR - 1) * 2;
          else
            force = att * (1 - Math.abs(dist - mid) / (width * 0.5));
          var nx = ddx / dist;
          var ny = ddy / dist;
          if (dist < 1e-6) {
            var t = (i + px) * 12.9898 + (i + px) / 10 * 78.233;
            fx += (Math.sin(t) * 43758.5453 % 1) - 0.5;
            t = (i + py) * 12.9898 + (i + py) / 10 * 78.233;
            fy += (Math.sin(t) * 43758.5453 % 1) - 0.5;
          } else {
            fx += nx * force * -50;
            fy += ny * force * -50;
          }
        }
      }
    }

    var lenSq = fx * fx + fy * fy;
    if (lenSq > MAX_FORCE * MAX_FORCE) {
      var len = Math.sqrt(lenSq);
      fx = fx / len * MAX_FORCE;
      fy = fy / len * MAX_FORCE;
    }
    vx += fx * dt;
    vy += fy * dt;
    vx *= damp;
    vy *= damp;
    px += vx * dt;
    py += vy * dt;
    px = ((px % rx) + rx) % rx;
    py = ((py % ry) + ry) % ry;
    pos[i * 2] = px;
    pos[i * 2 + 1] = py;
    vel[i * 2] = vx;
    vel[i * 2 + 1] = vy;
  }
};

ParticleSimulation.prototype.getVertexData = function () {
  var n = this.particleCount;
  var out = this._vertexBuffer;
  for (var i = 0; i < n; i++) {
    out[i * 3] = this.positions[i * 2];
    out[i * 3 + 1] = this.positions[i * 2 + 1];
    out[i * 3 + 2] = this.types[i];
  }
  return out;
};

ParticleSimulation.prototype.injectCluster = function (cx, cy, radius, count, typeIndices) {
  if (!typeIndices || typeIndices.length === 0) return;
  var pos = this.positions;
  var vel = this.velocities;
  var types = this.types;
  var rx = this.regionSize[0];
  var ry = this.regionSize[1];
  var maxP = this._maxParticles;
  var room = maxP - this.particleCount;
  count = Math.min(count, Math.max(0, room));
  if (count <= 0) return;
  for (var k = 0; k < count; k++) {
    var i = this.particleCount + k;
    var angle = Math.random() * Math.PI * 2;
    var r = Math.sqrt(Math.random()) * radius;
    pos[i * 2] = (cx + Math.cos(angle) * r + rx) % rx;
    pos[i * 2 + 1] = (cy + Math.sin(angle) * r + ry) % ry;
    if (pos[i * 2] < 0) pos[i * 2] += rx;
    if (pos[i * 2 + 1] < 0) pos[i * 2 + 1] += ry;
    vel[i * 2] = 0;
    vel[i * 2 + 1] = 0;
    types[i] = typeIndices[(Math.random() * typeIndices.length) | 0];
  }
  this.particleCount += count;
};
