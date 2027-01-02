/* What's My Location — Custom Editorial Map Renderer (no external tile/map CDN) */
(function (global) {
  'use strict';

  // Simplified landmass silhouettes in [lon, lat] order for a stylized editorial world map
  var LAND = [
    // North America
    [[-168,65],[-160,71],[-140,70],[-125,70],[-110,68],[-95,68],[-82,63],[-78,55],[-65,52],[-55,47],[-60,43],[-70,42],[-75,36],[-81,25],[-83,30],[-90,29],[-97,26],[-97,19],[-88,16],[-83,9],[-78,8],[-84,12],[-92,15],[-105,20],[-110,24],[-117,32],[-124,40],[-125,49],[-135,57],[-150,60],[-165,60]],
    // South America
    [[-81,9],[-75,11],[-62,10],[-50,2],[-35,-6],[-38,-15],[-42,-23],[-48,-28],[-54,-34],[-62,-40],[-68,-52],[-74,-52],[-72,-42],[-71,-30],[-70,-18],[-78,-8],[-81,0]],
    // Europe
    [[-10,36],[-9,43],[-2,43],[-5,48],[2,51],[8,54],[10,58],[5,60],[12,66],[20,70],[30,70],[40,66],[45,60],[38,55],[40,48],[30,45],[28,41],[23,38],[16,40],[12,44],[5,43],[-2,36]],
    // Africa
    [[-17,15],[-16,22],[-10,30],[0,36],[10,37],[20,32],[32,31],[35,25],[43,12],[51,11],[42,-2],[40,-12],[35,-20],[32,-28],[25,-34],[18,-34],[12,-28],[9,-18],[9,-5],[3,5],[-8,5],[-15,10]],
    // Asia
    [[40,66],[55,70],[70,73],[90,75],[110,74],[130,72],[150,70],[170,66],[178,64],[165,58],[155,52],[142,45],[135,40],[128,35],[122,30],[120,22],[110,18],[105,10],[100,5],[103,1],[98,8],[92,21],[88,22],[80,10],[77,8],[72,20],[68,24],[60,25],[55,22],[48,29],[42,37],[36,42],[42,50],[40,58]],
    // Australia
    [[113,-22],[122,-18],[130,-12],[136,-12],[142,-11],[146,-18],[153,-25],[152,-34],[145,-38],[136,-35],[128,-32],[115,-34],[113,-26]],
    // Greenland
    [[-52,60],[-42,60],[-30,68],[-22,76],[-35,82],[-55,82],[-60,72]],
    // UK / Ireland
    [[-10,51],[-6,50],[-2,51],[1,53],[-2,58],[-6,58],[-10,55]],
    // Japan
    [[130,31],[135,34],[140,36],[142,41],[145,44],[141,45],[138,40],[133,35]],
    // New Zealand
    [[172,-35],[176,-38],[178,-42],[174,-46],[168,-46],[171,-41]]
  ];

  var PALETTES = {
    light:   { ocean:'#e8eef4', land:'#ffffff', stroke:'#cbd5e1', grid:'rgba(15,23,42,0.07)', label:'#64748b', pin:'#0f172a', accuracy:'rgba(15,23,42,0.12)' },
    streets: { ocean:'#eef2f0', land:'#fafafa', stroke:'#cbd5e1', grid:'rgba(15,23,42,0.11)', label:'#475569', pin:'#0f172a', accuracy:'rgba(15,23,42,0.12)' },
    dark:    { ocean:'#0b1220', land:'#162236', stroke:'#27374d', grid:'rgba(148,163,184,0.10)', label:'#64748b', pin:'#f8fafc', accuracy:'rgba(248,250,252,0.14)' },
    sat:     { ocean:'#0c2233', land:'#1e4038', stroke:'#2d5f4e', grid:'rgba(255,255,255,0.07)', label:'#94a3b8', pin:'#ffffff', accuracy:'rgba(255,255,255,0.16)' }
  };

  function CustomMap(el, options) {
    options = options || {};
    this.el = typeof el === 'string' ? document.getElementById(el) : el;
    if (!this.el) return;
    this.el.style.position = 'relative';
    this.el.style.overflow = 'hidden';
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;touch-action:none;';
    this.el.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.layer = options.layer || 'light';
    this.center = { lat: 20, lon: 0 };
    this.target = { lat: 20, lon: 0 };
    this.zoom = options.zoom || 2;
    this.targetZoom = this.zoom;
    this.pin = null;
    this.accuracy = null;
    this.line = null;
    this.destination = null;
    this.dragging = false;
    this.last = null;
    this.pulse = 0;
    this._raf = null;

    // Built-in zoom + reset controls
    var ctrl = document.createElement('div');
    ctrl.className = 'wml-map-controls';
    ctrl.innerHTML = '<button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="out" aria-label="Zoom out">&minus;</button><button type="button" data-z="reset" aria-label="Reset view">&#8942;</button>';
    this.el.appendChild(ctrl);
    var self = this;
    ctrl.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var a = b.getAttribute('data-z');
      if (a === 'in') self.targetZoom = Math.min(14, self.targetZoom + 1);
      else if (a === 'out') self.targetZoom = Math.max(1, self.targetZoom - 1);
      else self.setView(self.pin ? self.pin[0] : 20, self.pin ? self.pin[1] : 0, 2);
      self._animate();
    });

    this.canvas.addEventListener('pointerdown', function (e) {
      self.dragging = true; self.last = { x: e.clientX, y: e.clientY };
      self.canvas.style.cursor = 'grabbing';
      self.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', function (e) {
      if (!self.dragging || !self.last) return;
      var dx = e.clientX - self.last.x, dy = e.clientY - self.last.y;
      self.last = { x: e.clientX, y: e.clientY };
      var degPerPx = 360 / (self._w() * Math.pow(2, self.zoom - 1));
      self.center.lon -= dx * degPerPx;
      self.center.lat = Math.max(-85, Math.min(85, self.center.lat + dy * degPerPx * 0.55));
      self.target.lon = self.center.lon; self.target.lat = self.center.lat;
      self.draw();
    });
    function endDrag() { self.dragging = false; self.last = null; self.canvas.style.cursor = 'grab'; }
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.targetZoom = Math.max(1, Math.min(14, self.zoom + (e.deltaY < 0 ? 0.6 : -0.6)));
      self._animate();
    }, { passive: false });

    window.addEventListener('resize', function () { self.resize(); });
    this.resize();
    this._loop();
  }

  CustomMap.prototype._w = function () { return this.el.clientWidth || 600; };
  CustomMap.prototype._h = function () { return this.el.clientHeight || 400; };
  CustomMap.prototype._scale = function () { return Math.pow(2, this.zoom - 1) * this._w() / 360; };
  CustomMap.prototype._project = function (lat, lon) {
    var s = this._scale();
    return {
      x: this._w() / 2 + (lon - this.center.lon) * s,
      y: this._h() / 2 - (lat - this.center.lat) * s * 0.85
    };
  };
  CustomMap.prototype.resize = function () {
    var dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(this._w() * dpr));
    this.canvas.height = Math.max(1, Math.round(this._h() * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  };
  CustomMap.prototype.setLayer = function (name) {
    if (PALETTES[name]) { this.layer = name; this.draw(); }
  };
  CustomMap.prototype.setView = function (lat, lon, zoom, opts) {
    if (typeof zoom === 'number') this.targetZoom = Math.max(1, Math.min(14, zoom));
    this.target = { lat: (typeof lat === 'number' ? lat : 20), lon: (typeof lon === 'number' ? lon : 0) };
    if (opts && opts.animate === false) { this.center = { lat: this.target.lat, lon: this.target.lon }; this.zoom = this.targetZoom; this.draw(); }
    else this._animate();
  };
  CustomMap.prototype._animate = function () {
    var self = this;
    if (this._raf) cancelAnimationFrame(this._raf);
    function step() {
      var dl = self.target.lat - self.center.lat;
      var dn = self.target.lon - self.center.lon;
      var dz = self.targetZoom - self.zoom;
      if (Math.abs(dl) < 0.01 && Math.abs(dn) < 0.01 && Math.abs(dz) < 0.01) {
        self.center = { lat: self.target.lat, lon: self.target.lon }; self.zoom = self.targetZoom; self.draw(); return;
      }
      self.center.lat += dl * 0.22; self.center.lon += dn * 0.22; self.zoom += dz * 0.22;
      self.draw(); self._raf = requestAnimationFrame(step);
    }
    step();
  };
  CustomMap.prototype._loop = function () {
    var self = this;
    function tick() { self.pulse += 0.03; if (self.pin) self.draw(); self._timer = setTimeout(function () { requestAnimationFrame(tick); }, 110); }
    tick();
  };

  CustomMap.prototype.draw = function () {
    var c = this.ctx, w = this._w(), h = this._h();
    var p = PALETTES[this.layer] || PALETTES.light;
    if (document.documentElement.getAttribute('data-theme') === 'dark' && this.layer === 'light') p = PALETTES.dark;
    c.clearRect(0, 0, w, h);
    c.fillStyle = p.ocean; c.fillRect(0, 0, w, h);

    // Graticule
    var s = this._scale();
    var step = this.zoom > 7 ? 1 : this.zoom > 4 ? 5 : this.zoom > 2 ? 15 : 30;
    c.strokeStyle = p.grid; c.lineWidth = 1;
    for (var lon = -180; lon <= 180; lon += step) {
      var x = this._project(0, lon).x;
      if (x < -10 || x > w + 10) continue;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke();
      if (this.zoom >= 3) { c.fillStyle = p.label; c.font = '10px Inter, sans-serif'; c.fillText(Math.abs(lon) + (lon >= 0 ? '°E' : '°W'), x + 4, 14); }
    }
    for (var lat = -80; lat <= 80; lat += step) {
      var y = this._project(lat, 0).y;
      if (y < -10 || y > h + 10) continue;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
    }
    // Equator highlight
    var eq = this._project(0, 0).y;
    if (eq > 0 && eq < h) { c.strokeStyle = p.grid; c.setLineDash([4, 5]); c.beginPath(); c.moveTo(0, eq); c.lineTo(w, eq); c.stroke(); c.setLineDash([]); }

    // Landmasses
    c.fillStyle = p.land; c.strokeStyle = p.stroke; c.lineWidth = 1.2;
    for (var i = 0; i < LAND.length; i++) {
      var poly = LAND[i];
      c.beginPath();
      for (var j = 0; j < poly.length; j++) {
        var pt = this._project(poly[j][1], poly[j][0]);
        if (j === 0) c.moveTo(pt.x, pt.y); else c.lineTo(pt.x, pt.y);
      }
      c.closePath(); c.fill(); c.stroke();
    }

    // Distance polyline
    if (this.line) {
      var a = this._project(this.line[0], this.line[1]);
      var b = this._project(this.line[2], this.line[3]);
      c.strokeStyle = p.pin; c.lineWidth = 2; c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); c.setLineDash([]);
      if (this.destination) {
        var dp = this._project(this.destination[0], this.destination[1]);
        c.fillStyle = '#fff'; c.strokeStyle = p.pin; c.lineWidth = 2.5;
        c.beginPath(); c.arc(dp.x, dp.y, 6, 0, Math.PI * 2); c.fill(); c.stroke();
      }
    }

    // Accuracy circle + pin
    if (this.pin) {
      var q = this._project(this.pin[0], this.pin[1]);
      if (this.accuracy && this.accuracy > 0) {
        var r = Math.max(10, this.accuracy * this._scale() * 0.85);
        c.fillStyle = p.accuracy; c.strokeStyle = p.stroke; c.lineWidth = 1;
        c.beginPath(); c.arc(q.x, q.y, Math.min(r, 350), 0, Math.PI * 2); c.fill(); c.stroke();
      }
      var pulseR = 13 + (Math.sin(this.pulse) + 1) * 8;
      c.strokeStyle = p.pin; c.globalAlpha = 0.25;
      c.beginPath(); c.arc(q.x, q.y, pulseR, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = p.pin; c.strokeStyle = '#fff'; c.lineWidth = 3;
      c.beginPath(); c.arc(q.x, q.y, 8, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(q.x, q.y, 2.6, 0, Math.PI * 2); c.fill();
    }

    // Editorial corner label
    c.fillStyle = p.label; c.font = '500 10px Inter, sans-serif';
    c.fillText('WML CARTOGRAPHY · ' + this.layer.toUpperCase(), 12, h - 12);
  };

  CustomMap.prototype.removeLayer = function (layer) {
    if (layer === 'distance') { this.line = null; this.destination = null; this.draw(); }
  };
  CustomMap.prototype.fitBounds = function (bounds) {
    var midLat = (bounds[0][0] + bounds[1][0]) / 2;
    var midLon = (bounds[0][1] + bounds[1][1]) / 2;
    var span = Math.max(Math.abs(bounds[0][0] - bounds[1][0]), Math.abs(bounds[0][1] - bounds[1][1]));
    var z = span > 80 ? 2 : span > 30 ? 3 : span > 10 ? 4 : span > 3 ? 6 : 8;
    this.setView(midLat, midLon, z);
  };
  CustomMap.prototype.setPin = function (lat, lon, accuracy) {
    this.pin = [lat, lon]; this.accuracy = accuracy || 0; this.draw();
  };
  CustomMap.prototype.setDistanceLine = function (lat1, lon1, lat2, lon2) {
    this.line = [lat1, lon1, lat2, lon2];
    this.destination = [lat2, lon2];
    this.draw();
    return { getBounds: function () { return [[lat1, lon1], [lat2, lon2]]; } };
  };
  CustomMap.prototype.setDestination = function (lat, lon) { this.destination = [lat, lon]; this.draw(); };

  global.WMLMap = CustomMap;
})(window);
