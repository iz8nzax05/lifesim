/**
 * Particle Life — GPU (RTX) or CPU. Sim region = canvas. No pan/zoom.
 */
(function () {
  var canvas = document.getElementById('canvas');
  if (!canvas) return;

  var contextOptions = { powerPreference: 'high-performance' };
  var renderer = new ParticleLifeRenderer(canvas, contextOptions);
  if (!renderer || !renderer.gl) {
    document.body.innerHTML = '<p>WebGL not supported</p>';
    return;
  }

  renderer.resize();
  var regionWidth = canvas.width;
  var regionHeight = canvas.height;
  var MAX_PARTICLES = 25000;
  var particleCount = 1200;
  var particleTypes = 5;
  var enabledTypes = [true, true, true, true, true, false, false, false, false, false];
  var spawnTypeEnabled = [true, true, true, true, true, false, false, false, false, false];
  var spawnCount = 80;
  var spawnRadius = 50;
  var spawnMouseX = null;
  var spawnMouseY = null;
  var selectedTypeForEdit = 0;
  var dampening = 0.85;
  var repulsionRadius = 20;
  var interactionRadius = 60;
  var densityLimit = 60;
  var particleRadius = 2;
  var STEP_DT = 1 / 120;
  var simSpeed = 1;
  var MIN_SPEED = 0.25;
  var MAX_SPEED = 3;

  function createSim() {
    return new ParticleSimulation({
      regionWidth: regionWidth,
      regionHeight: regionHeight,
      particleCount: particleCount,
      maxParticles: MAX_PARTICLES,
      particleTypes: particleTypes,
      seed: null,
      dampening: dampening,
      repulsionRadius: repulsionRadius,
      interactionRadius: interactionRadius,
      densityLimit: densityLimit,
      particleRadius: particleRadius
    });
  }
  function createSimGpu() {
    if (!renderer.isWebGL2 || typeof ParticleSimulationGPU !== 'function') return null;
    try {
      return new ParticleSimulationGPU(renderer.gl, {
        regionWidth: regionWidth,
        regionHeight: regionHeight,
        particleCount: Math.min(particleCount, 4096),
        maxParticles: 4096,
        particleTypes: particleTypes,
        seed: null,
        dampening: dampening,
        repulsionRadius: repulsionRadius,
        interactionRadius: interactionRadius,
        densityLimit: densityLimit,
        particleRadius: particleRadius
      });
    } catch (e) { return null; }
  }

  var sim = createSim();
  var simGpu = createSimGpu();
  var useGpu = function () { return simGpu && renderer.programGpu; };

  if (useGpu()) {
    particleCount = 4096;
    sim = createSim();
    simGpu = createSimGpu();
    console.log('Particle Life: using GPU (WebGL2).');
  } else {
    console.warn('Particle Life: using CPU. GPU path unavailable:', !renderer.isWebGL2 ? 'no WebGL2' : !simGpu ? 'ParticleSimulationGPU failed' : 'renderer.programGpu missing');
  }

  var updateBehaviorSlidersRef;
  var paused = false;
  var lastTime = 0;
  var frameCount = 0;
  var lastFpsTime = 0;
  var fps = 0;
  var lastFpsDisplay = -1;
  var MIN_DT = 1 / 600;
  var MAX_DT = 0.1;

  function update(currentTime) {
    requestAnimationFrame(update);
    try {
      currentTime = currentTime || performance.now();
      var dt = (currentTime - lastTime) / 1000 || 0;
      lastTime = currentTime;
      if (dt > MAX_DT) dt = MAX_DT;
      if (!paused && dt < MIN_DT) dt = MIN_DT;

      frameCount++;
      if (currentTime - lastFpsTime >= 1000) {
        fps = frameCount;
        frameCount = 0;
        lastFpsTime = currentTime;
      }

      if (!paused) {
        var stepDt = STEP_DT * simSpeed;
        if (useGpu()) simGpu.step(stepDt);
        else sim.step(stepDt);
      }
      if (useGpu()) renderer.drawFromGPU(simGpu);
      else renderer.draw(sim);
    } catch (e) {
      console.error('Particle Life update error:', e);
    }
    var fpsEl = document.getElementById('fps');
    if (fpsEl && fps !== lastFpsDisplay) {
      lastFpsDisplay = fps;
      var backend = useGpu() ? 'GPU' : 'CPU';
      fpsEl.textContent = fps + ' FPS · ' + backend;
    }
    var speedEl = document.getElementById('sim-speed');
    if (speedEl) speedEl.textContent = simSpeed.toFixed(1) + '×';
  }

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (e.deltaY > 0) simSpeed = Math.max(MIN_SPEED, simSpeed * 0.9);
    else simSpeed = Math.min(MAX_SPEED, simSpeed * 1.1);
    var speedEl = document.getElementById('sim-speed');
    if (speedEl) speedEl.textContent = simSpeed.toFixed(1) + '×';
  }, { passive: false });

  var uiVisible = true;
  function toggleMenu() {
    uiVisible = !uiVisible;
    var uiEl = document.getElementById('ui');
    var tabEl = document.getElementById('menu-tab');
    if (uiEl) uiEl.style.display = uiVisible ? 'block' : 'none';
    if (tabEl) {
      tabEl.textContent = uiVisible ? 'Hide' : 'Menu';
      tabEl.title = uiVisible ? 'Hide menu (M)' : 'Show menu (M)';
    }
  }
  document.getElementById('menu-tab').addEventListener('click', toggleMenu);

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') {
      e.preventDefault();
      paused = !paused;
    }
    if (e.code === 'KeyR') {
      e.preventDefault();
      var idx = getEnabledTypeIndices();
      if (useGpu()) simGpu.reset(true, false, idx);
      else sim.reset(true, false, idx);
    }
    if (e.code === 'Digit1') {
      e.preventDefault();
      doSpawn();
    }
    if (e.code === 'KeyM') {
      e.preventDefault();
      toggleMenu();
    }
  });

  function getEnabledTypeIndices() {
    var idx = [];
    for (var i = 0; i < 10; i++) if (enabledTypes[i]) idx.push(i);
    return idx.length ? idx : [0];
  }
  function getSpawnTypeIndices() {
    var idx = [];
    for (var i = 0; i < 10; i++) if (spawnTypeEnabled[i]) idx.push(i);
    return idx.length ? idx : [selectedTypeForEdit];
  }
  function canvasToSim(x, y) {
    var r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { x: regionWidth / 2, y: regionHeight / 2 };
    var sx = ((x - r.left) / r.width) * canvas.width;
    var sy = ((y - r.top) / r.height) * canvas.height;
    return { x: Math.max(0, Math.min(canvas.width, sx)), y: Math.max(0, Math.min(canvas.height, sy)) };
  }
  function doSpawn() {
    var types = getSpawnTypeIndices();
    var cx = (spawnMouseX != null && spawnMouseX >= 0 && spawnMouseX <= regionWidth) ? spawnMouseX : regionWidth / 2;
    var cy = (spawnMouseY != null && spawnMouseY >= 0 && spawnMouseY <= regionHeight) ? spawnMouseY : regionHeight / 2;
    var count = Math.max(10, Math.min(500, spawnCount));
    if (useGpu()) simGpu.injectCluster(cx, cy, spawnRadius, count, types);
    else sim.injectCluster(cx, cy, spawnRadius, count, types);
  }
  canvas.addEventListener('mousemove', function (e) {
    var p = canvasToSim(e.clientX, e.clientY);
    spawnMouseX = p.x;
    spawnMouseY = p.y;
  });
  canvas.addEventListener('mouseleave', function () {
    spawnMouseX = null;
    spawnMouseY = null;
  });
  function rgbFloatToHex(r, g, b) {
    return '#' + [r, g, b].map(function (x) {
      var h = Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16);
      return h.length === 1 ? '0' + h : h;
    }).join('');
  }
  function hexToRgbFloat(hex) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return [1, 1, 1];
    return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
  }

  window.addEventListener('resize', function () {
    renderer.resize();
    if (canvas.width !== regionWidth || canvas.height !== regionHeight) {
      regionWidth = canvas.width;
      regionHeight = canvas.height;
      var savedColors = new Float32Array(sim.colors);
      var savedForces = new Float32Array(sim.forces);
      sim = createSim();
      sim.colors.set(savedColors);
      sim.forces.set(savedForces);
      if (simGpu) {
        simGpu = createSimGpu();
        simGpu.colors.set(savedColors);
        simGpu.forces.set(savedForces);
        simGpu.uploadForces();
      }
    }
  });

  var countEl = document.getElementById('particle-count');
  var typesEl = document.getElementById('particle-types');
  var dampEl = document.getElementById('dampening');
  var repulsionEl = document.getElementById('repulsion-radius');
  var interactionEl = document.getElementById('interaction-radius');
  var densityEl = document.getElementById('density-limit');
  var pointSizeEl = document.getElementById('point-size');

  function applyParticleCount() {
    particleCount = Math.min(MAX_PARTICLES, Math.max(2, particleCount));
    var savedColors = new Float32Array(sim.colors);
    var savedForces = new Float32Array(sim.forces);
    sim = createSim();
    sim.colors.set(savedColors);
    sim.forces.set(savedForces);
    if (simGpu) {
      simGpu = createSimGpu();
      simGpu.colors.set(savedColors);
      simGpu.forces.set(savedForces);
      simGpu.uploadForces();
    }
    var el = document.getElementById('particle-count-value');
    if (el) el.value = particleCount.toLocaleString();
  }
  function applyParticleTypes() {
    for (var i = 0; i < 10; i++) enabledTypes[i] = (i < particleTypes);
    var savedColors = new Float32Array(sim.colors);
    var savedForces = new Float32Array(sim.forces);
    sim = createSim();
    sim.colors.set(savedColors);
    sim.forces.set(savedForces);
    if (simGpu) {
      simGpu = createSimGpu();
      simGpu.colors.set(savedColors);
      simGpu.forces.set(savedForces);
      simGpu.uploadForces();
    }
    var el = document.getElementById('particle-types-value');
    if (el) el.value = particleTypes;
    updateTypeSwatches();
    if (updateBehaviorSlidersRef) updateBehaviorSlidersRef();
  }

  function commitSliderInput(inputEl, min, max, setVariableAndSlider, formatValue, parseInput) {
    parseInput = parseInput || function (s) { return parseFloat(s, 10) || 0; };
    var raw = parseInput(inputEl.value);
    var v = Utils.clamp(raw, min, max);
    setVariableAndSlider(v);
    inputEl.value = formatValue(v);
  }
  var countSlider, typesSlider, dampSlider, repulsionSlider, interactionSlider, densitySlider, pointSizeSlider;
  if (countEl) {
    var countInput = document.getElementById('particle-count-value');
    countSlider = new Slider(countEl, Math.sqrt(particleCount), Math.sqrt(200), Math.sqrt(MAX_PARTICLES), function (v) {
      particleCount = Math.max(2, Math.min(MAX_PARTICLES, (v * v) | 0));
      countInput.value = particleCount.toLocaleString();
    }, function () { applyParticleCount(); });
    countInput.value = particleCount.toLocaleString();
    countInput.addEventListener('blur', function () { commitSliderInput(countInput, 2, MAX_PARTICLES, function (v) {
      particleCount = (v + 0.5) | 0; countSlider.setValue(Math.sqrt(particleCount)); applyParticleCount();
    }, function (x) { return x.toLocaleString(); }, function (s) { return parseInt(s.replace(/,/g, ''), 10) || 0; }); });
    countInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') countInput.blur(); });
  }
  if (typesEl) {
    var typesInput = document.getElementById('particle-types-value');
    typesSlider = new Slider(typesEl, particleTypes, 1, 10, function (v) {
      particleTypes = Math.max(1, Math.min(10, (v + 0.5) | 0));
      typesInput.value = particleTypes;
    }, function () { applyParticleTypes(); });
    typesInput.value = particleTypes;
    typesInput.addEventListener('blur', function () { commitSliderInput(typesInput, 1, 10, function (v) {
      particleTypes = (v + 0.5) | 0; typesSlider.setValue(particleTypes); applyParticleTypes();
    }, function (x) { return String(x); }, function (s) { return parseInt(s, 10) || 0; }); });
    typesInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') typesInput.blur(); });
  }
  if (dampEl) {
    var dampInput = document.getElementById('dampening-value');
    dampSlider = new Slider(dampEl, dampening, 0.5, 1, function (v) {
      dampening = v; sim.dampening = v; if (simGpu) simGpu.dampening = v;
      dampInput.value = v.toFixed(2);
    });
    dampInput.value = dampening.toFixed(2);
    dampInput.addEventListener('blur', function () { commitSliderInput(dampInput, 0.5, 1, function (v) {
      dampening = v; dampSlider.setValue(v); sim.dampening = v; if (simGpu) simGpu.dampening = v;
    }, function (x) { return x.toFixed(2); }); });
    dampInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') dampInput.blur(); });
  }
  if (repulsionEl) {
    var repulsionInput = document.getElementById('repulsion-radius-value');
    repulsionSlider = new Slider(repulsionEl, repulsionRadius, 5, 80, function (v) {
      repulsionRadius = (v + 0.5) | 0; sim.repulsionRadius = repulsionRadius; if (simGpu) simGpu.repulsionRadius = repulsionRadius;
      repulsionInput.value = repulsionRadius;
    });
    repulsionInput.value = repulsionRadius;
    repulsionInput.addEventListener('blur', function () { commitSliderInput(repulsionInput, 5, 80, function (v) {
      repulsionRadius = (v + 0.5) | 0; repulsionSlider.setValue(repulsionRadius); sim.repulsionRadius = repulsionRadius; if (simGpu) simGpu.repulsionRadius = repulsionRadius;
    }, function (x) { return String((x + 0.5) | 0); }, function (s) { return parseInt(s, 10) || 0; }); });
    repulsionInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') repulsionInput.blur(); });
  }
  if (interactionEl) {
    var interactionInput = document.getElementById('interaction-radius-value');
    interactionSlider = new Slider(interactionEl, interactionRadius, 20, 150, function (v) {
      interactionRadius = (v + 0.5) | 0; sim.interactionRadius = interactionRadius; if (simGpu) simGpu.interactionRadius = interactionRadius;
      interactionInput.value = interactionRadius;
    });
    interactionInput.value = interactionRadius;
    interactionInput.addEventListener('blur', function () { commitSliderInput(interactionInput, 20, 150, function (v) {
      interactionRadius = (v + 0.5) | 0; interactionSlider.setValue(interactionRadius); sim.interactionRadius = interactionRadius; if (simGpu) simGpu.interactionRadius = interactionRadius;
    }, function (x) { return String((x + 0.5) | 0); }, function (s) { return parseInt(s, 10) || 0; }); });
    interactionInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') interactionInput.blur(); });
  }
  if (densityEl) {
    var densityInput = document.getElementById('density-limit-value');
    densitySlider = new Slider(densityEl, densityLimit, 10, 120, function (v) {
      densityLimit = (v + 0.5) | 0; sim.densityLimit = densityLimit; if (simGpu) simGpu.densityLimit = densityLimit;
      densityInput.value = densityLimit;
    });
    densityInput.value = densityLimit;
    densityInput.addEventListener('blur', function () { commitSliderInput(densityInput, 10, 120, function (v) {
      densityLimit = (v + 0.5) | 0; densitySlider.setValue(densityLimit); sim.densityLimit = densityLimit; if (simGpu) simGpu.densityLimit = densityLimit;
    }, function (x) { return String((x + 0.5) | 0); }, function (s) { return parseInt(s, 10) || 0; }); });
    densityInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') densityInput.blur(); });
  }
  if (pointSizeEl) {
    var pointSizeInput = document.getElementById('point-size-value');
    pointSizeSlider = new Slider(pointSizeEl, particleRadius, 1, 8, function (v) {
      particleRadius = Math.max(1, Math.min(8, (v + 0.5) | 0)); sim.particleRadius = particleRadius; if (simGpu) simGpu.particleRadius = particleRadius;
      pointSizeInput.value = particleRadius;
    });
    pointSizeInput.value = particleRadius;
    pointSizeInput.addEventListener('blur', function () { commitSliderInput(pointSizeInput, 1, 8, function (v) {
      particleRadius = Math.max(1, Math.min(8, (v + 0.5) | 0)); pointSizeSlider.setValue(particleRadius); sim.particleRadius = particleRadius; if (simGpu) simGpu.particleRadius = particleRadius;
    }, function (x) { return String((x + 0.5) | 0); }, function (s) { return parseInt(s, 10) || 0; }); });
    pointSizeInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') pointSizeInput.blur(); });
  }

  var resetBtn = document.getElementById('reset-btn');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    var idx = getEnabledTypeIndices();
    if (useGpu()) simGpu.reset(true, false, idx);
    else sim.reset(true, false, idx);
  });

  function updateTypeSwatches() {
    var c = sim.colors;
    for (var i = 0; i < 10; i++) {
      var sw = document.getElementById('type-swatch-' + i);
      if (sw) {
        sw.style.background = rgbFloatToHex(c[i*4], c[i*4+1], c[i*4+2]);
        sw.classList.toggle('disabled', !enabledTypes[i]);
        sw.classList.toggle('selected', selectedTypeForEdit === i);
        var cb = document.getElementById('type-toggle-' + i);
        if (cb) cb.checked = enabledTypes[i];
      }
    }
    var row = document.getElementById('type-color-row');
    var picker = document.getElementById('type-color-picker');
    var idxEl = document.getElementById('type-edit-index');
    if (row) row.style.display = 'block';
    if (idxEl) idxEl.textContent = selectedTypeForEdit;
    if (picker) {
      var r = c[selectedTypeForEdit*4], g = c[selectedTypeForEdit*4+1], b = c[selectedTypeForEdit*4+2];
      picker.value = rgbFloatToHex(r, g, b);
    }
  }
  (function initTypeEditor() {
    var container = document.getElementById('type-swatches');
    if (!container) return;
    for (var i = 0; i < 10; i++) {
      (function (typeIndex) {
        var wrap = document.createElement('div');
        wrap.className = 'type-swatch-wrap';
        var sw = document.createElement('div');
        sw.className = 'type-swatch';
        sw.id = 'type-swatch-' + typeIndex;
        sw.title = 'Type ' + typeIndex + ' · click to edit color';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'type-toggle';
        cb.id = 'type-toggle-' + typeIndex;
        cb.title = 'Include in sim (reset to apply)';
        cb.checked = enabledTypes[typeIndex];
        cb.addEventListener('change', function () {
          enabledTypes[typeIndex] = cb.checked;
          sw.classList.toggle('disabled', !cb.checked);
        });
        sw.addEventListener('click', function () {
          selectedTypeForEdit = typeIndex;
          updateTypeSwatches();
          if (typeof updateBehaviorSliders === 'function') updateBehaviorSliders();
          var picker = document.getElementById('type-color-picker');
          if (picker) picker.focus();
        });
        wrap.appendChild(sw);
        wrap.appendChild(cb);
        container.appendChild(wrap);
      })(i);
    }
    var behaviorContainer = document.getElementById('behavior-sliders');
    var forceSliders = [];
    var forceValEls = [];
    if (behaviorContainer) {
      for (var k = 0; k < 10; k++) {
        (function (otherType) {
          var wrap = document.createElement('div');
          wrap.className = 'behavior-slider-wrap';
          var lbl = document.createElement('span');
          lbl.className = 'behavior-num';
          lbl.textContent = otherType;
          lbl.title = 'Pull to type ' + otherType + ': left = repel, right = attract';
          var slideDiv = document.createElement('div');
          slideDiv.className = 'slider';
          var inner = document.createElement('div');
          slideDiv.appendChild(inner);
          var valInput = document.createElement('input');
          valInput.type = 'text';
          valInput.className = 'val slider-value-input';
          valInput.setAttribute('aria-label', 'Force to type ' + otherType);
          wrap.appendChild(lbl);
          wrap.appendChild(slideDiv);
          wrap.appendChild(valInput);
          behaviorContainer.appendChild(wrap);
          var sl = new Slider(slideDiv, 0, -1, 1, function (v) {
            var idx = otherType * 10 + selectedTypeForEdit;
            sim.forces[idx] = v;
            if (simGpu) {
              simGpu.forces[idx] = v;
              simGpu.uploadForces();
            }
            valInput.value = v.toFixed(2);
          }, function () {});
          valInput.addEventListener('blur', function () {
            var raw = parseFloat(valInput.value, 10);
            if (isNaN(raw)) { valInput.value = sl.value.toFixed(2); return; }
            var v = Utils.clamp(raw, -1, 1);
            sl.setValue(v);
            var idx = otherType * 10 + selectedTypeForEdit;
            sim.forces[idx] = v;
            if (simGpu) { simGpu.forces[idx] = v; simGpu.uploadForces(); }
            valInput.value = v.toFixed(2);
          });
          valInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') valInput.blur(); });
          forceSliders.push(sl);
          forceValEls.push(valInput);
        })(k);
      }
    }
    function updateBehaviorSliders() {
      if (!sim || !sim.forces || forceSliders.length !== 10) return;
      var titleEl = document.getElementById('behavior-type-num');
      if (titleEl) titleEl.textContent = selectedTypeForEdit;
      for (var k = 0; k < 10; k++) {
        var v = sim.forces[k * 10 + selectedTypeForEdit];
        forceSliders[k].setValue(v);
        forceValEls[k].value = v.toFixed(2);
      }
    }
    updateBehaviorSlidersRef = updateBehaviorSliders;
    var picker = document.getElementById('type-color-picker');
    if (picker) {
      picker.addEventListener('input', function () {
        var rgb = hexToRgbFloat(picker.value);
        var i = selectedTypeForEdit;
        sim.colors[i*4] = rgb[0];
        sim.colors[i*4+1] = rgb[1];
        sim.colors[i*4+2] = rgb[2];
        sim.colors[i*4+3] = 1;
        if (simGpu) {
          simGpu.colors[i*4] = rgb[0];
          simGpu.colors[i*4+1] = rgb[1];
          simGpu.colors[i*4+2] = rgb[2];
          simGpu.colors[i*4+3] = 1;
        }
        updateTypeSwatches();
      });
    }
    updateTypeSwatches();
    updateBehaviorSliders();
  })();

  (function initSpawnPanel() {
    var container = document.getElementById('spawn-types');
    if (!container) return;
    for (var i = 0; i < 10; i++) {
      (function (t) {
        var label = document.createElement('label');
        label.title = 'Spawn type ' + t + ' when clicking Spawn';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = spawnTypeEnabled[t];
        cb.addEventListener('change', function () { spawnTypeEnabled[t] = cb.checked; });
        label.appendChild(cb);
        label.appendChild(document.createTextNode(t));
        container.appendChild(label);
      })(i);
    }
    var countEl = document.getElementById('spawn-count');
    var spawnCountInput = document.getElementById('spawn-count-value');
    if (countEl && spawnCountInput) {
      var spawnCountSlider = new Slider(countEl, spawnCount, 20, 300, function (v) {
        spawnCount = (v + 0.5) | 0;
        spawnCountInput.value = spawnCount;
      }, function () {});
      spawnCountInput.value = spawnCount;
      spawnCountInput.addEventListener('blur', function () {
        var raw = parseInt(spawnCountInput.value, 10);
        if (isNaN(raw)) { spawnCountInput.value = spawnCount; return; }
        var v = Math.max(20, Math.min(300, raw));
        spawnCount = v;
        spawnCountSlider.setValue(v);
        spawnCountInput.value = spawnCount;
      });
      spawnCountInput.addEventListener('keydown', function (e) { if (e.code === 'Enter') spawnCountInput.blur(); });
    }
    var spawnBtn = document.getElementById('spawn-btn');
    if (spawnBtn) spawnBtn.addEventListener('click', doSpawn);
  })();

  lastTime = performance.now();
  function startLoop() {
    renderer.resize();
    regionWidth = canvas.width;
    regionHeight = canvas.height;
    var savedColors = (sim && sim.colors) ? new Float32Array(sim.colors) : null;
    var savedForces = (sim && sim.forces) ? new Float32Array(sim.forces) : null;
    sim = createSim();
    simGpu = createSimGpu();
    if (useGpu()) {
      particleCount = 4096;
      sim = createSim();
      simGpu = createSimGpu();
    }
    if (savedColors) {
      sim.colors.set(savedColors);
      if (simGpu) simGpu.colors.set(savedColors);
    }
    if (savedForces) {
      sim.forces.set(savedForces);
      if (simGpu) {
        simGpu.forces.set(savedForces);
        simGpu.uploadForces();
      }
    }
    if (typeof updateTypeSwatches === 'function') updateTypeSwatches();
    if (updateBehaviorSlidersRef) updateBehaviorSlidersRef();
    requestAnimationFrame(update);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startLoop);
  } else {
    requestAnimationFrame(startLoop);
  }
})();
