/**
 * Slider component (pattern from Fluid_Project/slider.js).
 * changeCallback(newValue) on drag; optional releaseCallback() when mouse released.
 * Redraw retries via requestAnimationFrame when element has no size yet (Fluid pattern).
 */
function Slider(element, initial, min, max, changeCallback, releaseCallback) {
  this.value = initial;
  this.min = min;
  this.max = max;
  this.div = element;
  this.changeCallback = changeCallback;
  this.releaseCallback = releaseCallback || function () {};
  this.mousePressed = false;

  // Use existing first child as fill bar if present (avoid dupe when HTML has <div></div>)
  this.innerDiv = this.div.firstElementChild;
  if (!this.innerDiv) {
    this.innerDiv = document.createElement('div');
    this.div.appendChild(this.innerDiv);
  }
  this.innerDiv.style.position = 'absolute';
  this.innerDiv.style.left = '0';
  this.innerDiv.style.top = '0';
  this.innerDiv.style.height = '100%';
  this.div.style.position = 'relative';

  var self = this;
  this.div.addEventListener('mousedown', function (e) {
    self.mousePressed = true;
    self._onChange(e);
  });
  document.addEventListener('mouseup', function () {
    if (self.mousePressed && self.releaseCallback) self.releaseCallback();
    self.mousePressed = false;
  });
  document.addEventListener('mousemove', function (e) {
    if (self.mousePressed) self._onChange(e);
  });

  this.redraw();
}

Slider.prototype.redraw = function (isRetry) {
  var w = this.div.offsetWidth;
  var h = this.div.offsetHeight;
  if ((w <= 0 || h <= 0) && !isRetry) {
    var self = this;
    requestAnimationFrame(function () { self.redraw(true); });
    return;
  }
  if (w <= 0) return;
  var f = (this.value - this.min) / (this.max - this.min);
  this.innerDiv.style.width = (f * w) + 'px';
  this.innerDiv.style.height = (h || 8) + 'px';
};

Slider.prototype._onChange = function (event) {
  var w = this.div.offsetWidth;
  if (w <= 0) return;
  var x = Utils.getMousePosition(event, this.div).x;
  this.value = Utils.clamp((x / w) * (this.max - this.min) + this.min, this.min, this.max);
  this.redraw();
  this.changeCallback(this.value);
};

Slider.prototype.setValue = function (v) {
  this.value = Utils.clamp(v, this.min, this.max);
  this.redraw();
};
