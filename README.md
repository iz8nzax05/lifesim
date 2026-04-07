# LifeSim

Browser particle life simulation. Particles attract and repel each other based on a configurable force matrix — tweak the numbers and watch completely different behaviors emerge. Physics runs entirely on the GPU.

---

## How the GPU simulation works

Position and velocity are stored as `(px, py, vx, vy)` packed into a 1×N `RGBA32F` float texture. Each frame, a fragment shader renders to the *other* texture, then they swap — ping-pong.

The physics shader loops over every particle for each particle (O(n²) in GLSL), computing:
- **Repulsion** within `repR`: `force = (dist / repR - 1.0) * 2.0`
- **Attraction/repulsion** within `interR`: looked up from a 10×10 `R32F` force matrix via `texelFetch`
- **Density limiting**: reduces attractive forces when too many same-type particles are nearby
- **Toroidal wrapping**: `delta -= round(delta / region) * region`

Rendering reads positions directly from the texture in the vertex shader using `gl_VertexID` — no CPU readback. Single `gl.drawArrays(gl.POINTS, ...)` call per frame.

GPU sim is capped at 4096 particles — hard limit from the fragment shader loop. CPU fallback handles up to 25,000 but is slower.

---

## Controls

- Sliders: particle count, types (1–10), dampening, repulsion/interaction radius, density limit, point size
- **Force matrix**: per-type sliders for attraction to every other type (-1 repel → +1 attract)
- **Type colors**: click type swatch → color picker
- **Spawn at cursor**: pick types + count → click or press `1`
- `Space` pause · `R` reset · `Scroll` sim speed (0.25×–3×) · `M` toggle menu

---

## Running it

```bash
# Windows
start-server.bat

# Any platform
python -m http.server 8080
```
Then open `http://localhost:8080`.

Requires WebGL2. Falls back to a CPU version if unavailable — same physics, spatial grid optimization, runs on the main thread.

---

## Structure

```
index.html              # Canvas + UI (143 lines)
js/
  simulation-gpu.js     # GPU ping-pong physics + shader (327 lines)
  simulation.js         # CPU fallback simulation (248 lines)
  simulation-worker.js  # Worker wrapper for CPU sim (43 lines)
  renderer.js           # WebGL2 point sprite renderer (204 lines)
  app.js                # App loop, controls, UI binding (590 lines)
  slider.js             # Custom slider widget (69 lines)
  utils.js              # Utilities (13 lines)
```

**~1,640 lines.**
