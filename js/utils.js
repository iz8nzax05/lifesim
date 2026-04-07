/**
 * Minimal utilities (pattern from Fluid_Project/utilities.js).
 * Use for clamp, getMousePosition, etc. across Particle Life web and other demos.
 */
var Utils = {
  clamp: function (x, min, max) {
    return Math.max(min, Math.min(max, x));
  },
  getMousePosition: function (event, element) {
    var r = element.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }
};
