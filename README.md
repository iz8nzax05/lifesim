# LifeSim

This is a browser-based particle life simulation. Particles attract and repel each other
according to a configurable force matrix, and tweaking the numbers produces completely
different emergent behavior. Physics runs entirely on the GPU: positions and velocities get
packed into a floating-point texture, and each frame a fragment shader computes the next state
into a second texture, then the two swap. That ping-pong technique keeps everything on the GPU
with no readback to the CPU. Attraction and repulsion between particle types come from a 10×10
force matrix sampled per pair, with density limiting so overcrowded same-type particles don't
just clump forever, and toroidal wrapping so the space has no edges.

It's capped at 4096 particles on the GPU path, since that's a hard limit of the per-particle
loop running inside the shader. A slower CPU fallback handles up to 25,000.

Controls: sliders for particle count, number of types, dampening, repulsion/interaction radius,
density limit, and point size, plus a full force matrix where you drag each type's pull toward
every other type from repel to attract, and a color picker per type. Click or press 1 to spawn
at the cursor, Space pauses, R resets, scroll adjusts sim speed (0.25x to 3x), M toggles the
menu.

```bash
# Windows
start-server.bat

# any platform
python -m http.server 8080
```
Then open `http://localhost:8080`. It needs WebGL2, and falls back to a CPU version with the
same physics but a spatial grid instead of the GPU trick if that's not available.
