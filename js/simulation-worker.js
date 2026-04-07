/**
 * Web Worker: runs Particle Life step on a separate core.
 * Uses 2 cores total (main = render, worker = sim).
 */
importScripts('simulation.js');

var sim = null;

onmessage = function (e) {
  var d = e.data;
  if (d.type === 'step') {
    var n = d.particleCount;
    if (!sim || sim.particleCount !== n) {
      sim = new ParticleSimulation({
        regionWidth: d.regionSize[0],
        regionHeight: d.regionSize[1],
        particleCount: n,
        particleTypes: d.particleTypes,
        dampening: d.dampening,
        repulsionRadius: d.repulsionRadius,
        interactionRadius: d.interactionRadius,
        densityLimit: d.densityLimit
      });
    }
    sim.positions.set(new Float32Array(d.positions));
    sim.velocities.set(new Float32Array(d.velocities));
    sim.types.set(new Uint32Array(d.types));
    sim.forces.set(new Float32Array(d.forces));
    sim.dampening = d.dampening;
    sim.regionSize[0] = d.regionSize[0];
    sim.regionSize[1] = d.regionSize[1];
    var steps = d.stepsPerFrame | 0;
    if (steps < 1) steps = 1;
    var stepDt = d.stepDt || (1 / 120);
    while (steps--) sim.step(stepDt);
    postMessage({
      positions: sim.positions.buffer,
      velocities: sim.velocities.buffer
    }, [sim.positions.buffer, sim.velocities.buffer]);
    sim.positions = new Float32Array(n * 2);
    sim.velocities = new Float32Array(n * 2);
  }
};
