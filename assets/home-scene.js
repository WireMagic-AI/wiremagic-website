/**
 * @file home-scene — The ink landscape on the home page, painted live by two brushes.
 * @module website/assets
 *
 * A `[data-scene]` element holds two canvases. On the first, three ranges of mountains are
 * washed in by two brushes that work at the same time, one from each side; mist drifts between
 * the ranges, and a sun, a boat and birds are drawn and then move by themselves. The second
 * canvas carries the brushes. In the first screen (`data-scene="hero"`) the brushes also draw two
 * wireframes that turn into finished interface cards, and the picture is signed with a seal.
 *
 * Nothing here is needed to read the page: the text is ordinary markup above the canvases. With
 * reduced motion the finished picture is painted at once and nothing moves.
 */
(function () {
  "use strict";

  var INK = "28,25,22";
  var MIST = "250,245,236";
  var RED = "190,60,44";
  var COATS = 12;
  var MARGIN = 36;
  var TAU = Math.PI * 2;

  // ---------- small tools ----------
  function seeded(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function noiseOf(rand) {
    var grid = [];
    for (var i = 0; i < 512; i++) grid.push(rand());
    return function (x) {
      var i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
      return grid[i & 511] + (grid[(i + 1) & 511] - grid[i & 511]) * u;
    };
  }
  function rgba(rgb, a) { return "rgba(" + rgb + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")"; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function dab(x, px, py, r, a, rgb) { x.fillStyle = rgba(rgb, a); x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill(); }
  /** A polyline resampled at an even spacing. */
  function dense(pts, step) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(d / step));
      for (var k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    return out;
  }
  function quad(a, c, b, n) {
    var out = [];
    for (var i = 0; i <= n; i++) { var t = i / n, u = 1 - t; out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); }
    return out;
  }
  function roundRect(x, y, w, h, r) {
    var p = [[x + r, y], [x + w - r, y]];
    function corner(cx, cy, a0) { for (var i = 1; i <= 6; i++) { var a = a0 + (Math.PI / 2) * (i / 6); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } }
    corner(x + w - r, y + r, -Math.PI / 2); p.push([x + w, y + h - r]); corner(x + w - r, y + h - r, 0);
    p.push([x + r, y + h]); corner(x + r, y + h - r, Math.PI / 2); p.push([x, y + r]); corner(x + r, y + r, Math.PI);
    return p;
  }
  function pill(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); c.fill(); }

  // ---------- what is drawn ----------
  // Peaks are [x, height, left width, right width, sharpness]; x and widths in fractions of the
  // width, heights in fractions of the height unit. The middle is kept low: the headline sits there.
  var LAND = {
    far: { base: 0.705, span: 0.3, rgb: "98,110,124", wash: 0.4, depth: 0.25, mid: 0.45, midA: 0.5, endA: 0, lineRgb: "72,82,94", line: 0.46, r: 1.5, rough: 9, cun: 1, dots: 0, pines: 0,
      peaks: [[-0.02, 0.25, 0.1, 0.13, 1.5], [0.13, 0.19, 0.08, 0.1, 1.4], [0.27, 0.105, 0.07, 0.09, 1.5], [0.42, 0.055, 0.08, 0.08, 1.6], [0.58, 0.07, 0.07, 0.08, 1.5], [0.72, 0.12, 0.08, 0.07, 1.4], [0.86, 0.2, 0.1, 0.08, 1.45], [1.01, 0.27, 0.11, 0.1, 1.5]] },
    mid: { base: 0.8, span: 0.3, rgb: "64,68,74", wash: 0.56, depth: 0.3, mid: 0.5, midA: 0.52, endA: 0, lineRgb: "36,35,36", line: 0.62, r: 1.9, rough: 13, cun: 3, dots: 2, pines: 3,
      peaks: [[0.02, 0.24, 0.1, 0.1, 1.35], [0.17, 0.15, 0.07, 0.09, 1.5], [0.33, 0.06, 0.08, 0.1, 1.6], [0.66, 0.065, 0.09, 0.08, 1.6], [0.8, 0.14, 0.08, 0.07, 1.45], [0.95, 0.25, 0.1, 0.1, 1.35]] },
    near: { base: 1.0, span: 0.32, rgb: "30,27,25", wash: 0.93, depth: 0, mid: 0.5, midA: 0.96, endA: 0.9, lineRgb: INK, line: 0.85, r: 2.3, rough: 16, cun: 0, dots: 3, pines: 5,
      peaks: [[-0.01, 0.3, 0.08, 0.12, 1.3], [0.12, 0.17, 0.06, 0.09, 1.5], [0.24, 0.07, 0.06, 0.08, 1.6], [0.84, 0.08, 0.07, 0.06, 1.6], [0.93, 0.2, 0.07, 0.07, 1.35], [1.02, 0.26, 0.08, 0.08, 1.4]] }
  };
  var BOAT = [quad([-36, -5], [-20, 7], [0, 7], 10).concat(quad([0, 7], [22, 7], [36, -6], 10)), [[-30, 0], [30, -1]], quad([-17, 0], [-5, -15], [8, 0], 12), [[20, -1], [20, -10]], [[13, -13], [20, -16], [27, -13]], [[13, -21], [33, 8]]];
  var FISH = [quad([-15, 0], [-2, -10], [15, 0], 10).concat(quad([15, 0], [-2, 10], [-15, 0], 10)), [[-15, 0], [-25, -8], [-22, 0], [-25, 8], [-15, 0]]];
  var PAVILION = [quad([-17, -13], [-8, -21], [0, -27], 8).concat(quad([0, -27], [8, -21], [17, -13], 8)), [[-17, -13], [17, -13]], [[-10, -13], [-10, 0]], [[10, -13], [10, 0]], [[-14, 0], [14, 0]]];
  var PALETTES = [
    { tip: "#1d1916", ferrule: "#caa558", h0: "#a8743f", h1: "#cf9a5c", h2: "#8a5a2f", cap: "#b63c2c", glow: null },
    { tip: "#16182a", ferrule: "#c3c6cf", h0: "#262b49", h1: "#454d7c", h2: "#151830", cap: "#d6b25e", glow: "110,130,255" }
  ];
  function birdShape(f) { return [quad([-11, -6 * f], [-5, -7 * f - 2], [0, 0], 8), quad([0, 0], [5, -7 * f - 2], [10, -5 * f], 8)]; }
  /** The outlines of the two wireframes, in the coordinates of their cards. */
  function cardShapes(name, w, h) {
    if (name === "win") {
      var sx = w / 252, sy = h / 172;
      return [roundRect(0, 0, w, h, 13), [[1, 26], [w - 1, 26]], [[11, 13], [14, 13]], [[24, 13], [27, 13]], [[37, 13], [40, 13]], [[16 * sx, 46 * sy], [92 * sx, 46 * sy]],
        [[16, 112], [34, 90], [50, 96], [66, 104], [92, 66], [112, 96], [134, 92], [156, 68], [178, 80], [202, 74], [236, 78]].map(function (p) { return [p[0] * sx, p[1] * sy]; }),
        [[16 * sx, 122 * sy], [236 * sx, 122 * sy]], roundRect(15 * sx, 132 * sy, 68 * sx, 22 * sy, 6), roundRect(92 * sx, 132 * sy, 68 * sx, 22 * sy, 6), roundRect(169 * sx, 132 * sy, 68 * sx, 22 * sy, 6)];
    }
    var px = w / 150, py = h / 300;
    return [roundRect(0, 0, w, h, 25), roundRect(53 * px, 9, 44 * px, 11, 5.5), roundRect(12 * px, 30 * py, 126 * px, 96 * py, 8), [[12 * px, 30 * py], [138 * px, 126 * py]], [[138 * px, 30 * py], [12 * px, 126 * py]],
      [[12 * px, 146 * py], [92 * px, 146 * py]], [[12 * px, 164 * py], [126 * px, 164 * py]], roundRect(12 * px, 180 * py, 126 * px, 8, 4), roundRect(12 * px, 242 * py, 126 * px, 36 * py, 10)];
  }

  function scene(root) {
    var mode = root.getAttribute("data-scene");
    var paint = root.querySelector("[data-scene-paint]"), topc = root.querySelector("[data-scene-brushes]");
    if (!paint || !topc || !paint.getContext) return;
    var pc = paint.getContext("2d"), tc = topc.getContext("2d");
    // `?scene=still` paints the finished picture at once and lets it live: for screenshots and checks.
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var atOnceAlways = /[?&]scene=still\b/.test(location.search);
    var W = 0, H = 0, U = 0, Q = 1, DPR = 1, SC = 1, run = 0, instant = false, last = 0, clock = 0, started = false, finished = false, onScreen = true, dirty = false;
    var L = {}, jobs = [], autos = [], birds = [], fishes = [], ripples = [], sparks = [], ui = {}, mist = null, boat = null, sun = null, brushes = [];
    var pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
    var nextFlock = 16000, nextIdle = 11000;

    function job(step, id) {
      if (instant) { var guard = 0; while (!step(1e7) && guard++ < 4000) { /* run to its end */ } return Promise.resolve(); }
      return new Promise(function (resolve, reject) { jobs.push({ step: step, resolve: resolve, reject: reject, id: id }); });
    }
    function wait(ms, id) { var t = 0; return job(function (dt) { t += dt; return t >= ms; }, id); }
    function spark(x, y, rgb, n, power) {
      if (instant) return;
      for (var i = 0; i < n; i++) { var a = Math.random() * TAU, v = (0.02 + Math.random() * 0.07) * (power || 1); sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.03, life: 0, max: 500 + Math.random() * 700, rgb: rgb, r: 0.8 + Math.random() * 1.6 }); }
    }

    // ---------- layers ----------
    function makeLayer(w, h, ox, oy, q) {
      var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * q)); c.height = Math.max(1, Math.round(h * q));
      var x = c.getContext("2d"); x.setTransform(q, 0, 0, q, -ox * q, -oy * q);
      return { c: c, x: x, w: w, h: h, ox: ox, oy: oy, a: 1 };
    }
    function pine(x, px, py, h, rgb, a) {
      x.strokeStyle = rgba(rgb, a); x.lineCap = "round"; x.lineWidth = Math.max(1, h * 0.07);
      x.beginPath(); x.moveTo(px, py + 2); x.lineTo(px + h * 0.05, py - h); x.stroke();
      for (var i = 0; i < 3; i++) { var yy = py - h * (0.34 + 0.24 * i), ww = h * (0.4 - 0.1 * i); x.lineWidth = Math.max(0.9, h * (0.085 - 0.012 * i)); x.beginPath(); x.moveTo(px - ww, yy + ww * 0.3); x.quadraticCurveTo(px + h * 0.02, yy - ww * 0.25, px + ww, yy + ww * 0.3); x.stroke(); }
    }
    function makeLand(name, seed) {
      var def = LAND[name], rand = seeded(seed), lay = makeLayer(W + 2 * MARGIN, H + 30, -MARGIN, 0, Q);
      lay.def = def; lay.noise = noiseOf(rand); lay.triggers = [];
      var s = 0.045, peaks = def.peaks.map(function (p) { return { x: p[0] * W, h: p[1] * U, wl: p[2] * W, wr: p[3] * W, k: p[4] }; });
      var zero = Math.log(peaks.length) / s;
      // A smooth maximum over the peaks, so each keeps its own outline and the saddles stay round.
      lay.fn = function (x) {
        var sum = 0;
        for (var i = 0; i < peaks.length; i++) { var p = peaks[i], u = Math.abs(x - p.x) / (x < p.x ? p.wl : p.wr); sum += Math.exp(s * p.h * Math.exp(-2.3 * Math.pow(u, p.k))); }
        return def.base * H - (Math.log(sum) / s - zero) - (lay.noise(x * 0.01 + 7) - 0.5) * def.rough - (lay.noise(x * 0.047 + 31) - 0.5) * def.rough * 0.4;
      };
      lay.depth = function (y) { return def.depth ? U * def.depth : H + 30 - y; };
      // What appears on a slope once the brush has passed: texture strokes, moss dots, small pines.
      peaks.forEach(function (p) {
        var j, side;
        function texture(side) {
          var w = side < 0 ? p.wl : p.wr, x0 = p.x + side * w * (0.05 + 0.45 * rand()), len = (22 + rand() * 62) * (p.h / (0.2 * U) + 0.4) * SC, ang = Math.PI / 2 - side * (0.3 + rand() * 0.5), bend = (rand() - 0.5) * 0.7;
          var pts = [], x = x0, y = lay.fn(x0) + 5 + rand() * 16;
          for (var d = 0; d < len; d += 1.6) { var a = ang + bend * (d / len); x += Math.cos(a) * 1.6; y += Math.sin(a) * 1.6; y = Math.max(y, lay.fn(x) + 4); pts.push([x, y]); }
          if (pts.length > 2) lay.triggers.push({ x: x0, go: function () { autos.push({ x: lay.x, pts: pts, i: 0, t: 0, dur: 380 + len * 4, r: 1.9, a: name === "far" ? 0.1 : 0.17, rgb: def.lineRgb }); } });
        }
        function moss() {
          var cx = p.x + (rand() - 0.5) * (p.wl + p.wr) * 0.5, n = 3 + Math.floor(rand() * 4), list = [];
          for (var k = 0; k < n; k++) { var x = cx + (rand() - 0.5) * 26; list.push([x, lay.fn(x) - rand() * 4 + 1.5, 1.3 + rand() * 2]); }
          lay.triggers.push({ x: cx, go: function () { list.forEach(function (d) { dab(lay.x, d[0], d[1], d[2], 0.7, def.lineRgb); }); } });
        }
        function tree() {
          var x = p.x + (rand() - 0.5) * (p.wl + p.wr) * 0.85, h = ((name === "near" ? 15 : 9) + rand() * (name === "near" ? 14 : 7)) * (0.6 + 0.4 * SC);
          lay.triggers.push({ x: x, go: function () { pine(lay.x, x, lay.fn(x) + 1, h, def.lineRgb, name === "near" ? 0.92 : 0.7); } });
        }
        for (side = -1; side <= 1; side += 2) for (j = 0; j < def.cun; j++) texture(side);
        for (j = 0; j < def.dots; j++) moss();
        if (p.h > 0.1 * U) for (j = 0; j < def.pines; j++) tree();
      });
      return lay;
    }
    // The wash arrives in thin coats, each a little deeper and a little later than the one before,
    // so the ink has a soft front and seems to soak downwards behind the brush.
    function wash(lay, x, coat) {
      var d = lay.def, y = lay.fn(x), tone = Math.min(0.97, d.wash * (0.78 + 0.44 * lay.noise(x * 0.012 + 3))), a = 1 - Math.pow(1 - tone, 1 / COATS);
      var dep = lay.depth(y) * (d.endA ? 1 : 0.38 + 0.62 * (coat / (COATS - 1))), g = lay.x.createLinearGradient(0, y, 0, y + dep);
      // A thin coat is only a few alpha levels deep. Each stop is nudged at random so those levels
      // never line up into bands; over all the coats the nudges average into the grain of the paper.
      for (var k = 0; k <= 10; k++) { var s = k / 10, fall = s <= d.mid ? 1 + (d.midA - 1) * (s / d.mid) : d.midA + (d.endA - d.midA) * ((s - d.mid) / (1 - d.mid)); g.addColorStop(s, rgba(d.rgb, a * fall * (0.72 + 0.56 * Math.random()))); }
      lay.x.fillStyle = g; lay.x.fillRect(x, y, 2, dep);
    }

    // ---------- the brushes ----------
    function Brush(pal) { this.pal = pal; this.x = 0; this.y = 0; this.px = 0; this.lean = 0.5; this.lift = 1; this.alpha = 0; this.down = false; this.busy = false; this.rest = [0, 0]; }
    function glide(b, x, y, id, ms) {
      var x0 = b.x, y0 = b.y, d = Math.hypot(x - x0, y - y0), t = 0, dur = ms || clamp(d * 1.25, 240, 760), cx = (x0 + x) / 2, cy = (y0 + y) / 2 - Math.min(130, d * 0.28);
      b.alpha = 1;
      return job(function (dt) { t = Math.min(1, t + dt / dur); var e = ease(t), u = 1 - e; b.x = u * u * x0 + 2 * u * e * cx + e * e * x; b.y = u * u * y0 + 2 * u * e * cy + e * e * y; return t >= 1; }, id);
    }
    /** Ink a path into a layer; the line follows the tip. */
    function ink(b, lay, pts, o, id) {
      var n = pts.length - 1, i = 0, t = 0, dur = o.dur || Math.max(140, n * 2.5);
      return glide(b, pts[0][0], pts[0][1], id).then(function () {
        return job(function (dt) {
          t = Math.min(1, t + dt / dur);
          var target = Math.round(ease(t) * n);
          for (; i <= target; i++) {
            var k = i / Math.max(1, n), press = o.taper ? 0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, k * 1.15)) : 1;
            dab(lay.x, pts[i][0] + (Math.random() - 0.5) * 0.5, pts[i][1] + (Math.random() - 0.5) * 0.5, o.r * press, o.a, o.rgb || INK);
          }
          b.x = pts[target][0]; b.y = pts[target][1]; b.down = true;
          return t >= 1;
        }, id);
      });
    }
    /** Follow a path without inking a layer: the thing being drawn renders itself from `progress`. */
    function trace(b, pts, dur, id, progress) {
      var t = 0, n = pts.length - 1;
      return glide(b, pts[0][0], pts[0][1], id).then(function () {
        return job(function (dt) { t = Math.min(1, t + dt / dur); var e = ease(t), p = pts[Math.round(e * n)]; b.x = p[0]; b.y = p[1]; b.down = true; progress(e); return t >= 1; }, id);
      });
    }
    /** One brush paints a stretch of a range: the outline, then the wash behind it. */
    function ridge(b, lay, x0, x1, dur, id) {
      var dir = x1 > x0 ? 1 : -1, n = Math.ceil(Math.abs(x1 - x0) / 1.5), i = 0, t = 0, d = lay.def, start = Math.round(x0) - (dir < 0 ? 2 : 0), front = [], speed = Math.abs(x1 - x0) / dur, over = 0;
      for (var c = 0; c < COATS; c++) front.push(start);
      // Each two-pixel strip of wash belongs to exactly one brush: [min, max).
      function inside(w) { return dir > 0 ? w < x1 : w >= x1; }
      function fire(hx) { lay.triggers.forEach(function (tr) { if (!tr.done && dir * (hx - tr.x) >= 0 && dir * (tr.x - x0) >= 0) { tr.done = true; tr.go(); } }); }
      function washes(hx) { for (var c = 0; c < COATS; c++) for (; dir * (hx - front[c]) > 6 + c * 11 && inside(front[c]); front[c] += dir * 2) wash(lay, front[c], c); }
      return glide(b, x0, lay.fn(x0), id).then(function () {
        for (var s0 = 0; s0 < 5; s0++) dab(lay.x, x0 + dir * s0 * 3, lay.fn(x0 + dir * s0 * 3), d.r * (2.6 - s0 * 0.35), d.line * 0.22, d.lineRgb); // the first touch leaves more ink
        return job(function (dt) {
          t = Math.min(1, t + dt / dur);
          var target = Math.round(ease(t) * n);
          for (; i <= target; i++) {
            var x = x0 + dir * i * 1.5, y = lay.fn(x), high = clamp((d.base * H - y) / (d.span * U), 0, 1), press = 0.55 + 0.9 * lay.noise(x * 0.021 + 9);
            if (!(lay.noise(x * 0.31 + 50) > 0.78 && high < 0.4)) dab(lay.x, x, y + (lay.noise(x * 0.5) - 0.5), d.r * press, d.line * (0.42 + 0.58 * high), d.lineRgb);
          }
          var hx = x0 + dir * target * 1.5;
          washes(hx); fire(hx);
          b.x = hx; b.y = lay.fn(hx); b.down = true;
          if (t >= 1) job(function (dt2) { over += speed * dt2; washes(x1 + dir * over); return !inside(front[COATS - 1]); }, id); // the ink keeps soaking in after the brush has left
          return t >= 1;
        }, id);
      });
    }
    function drawBrush(b) {
      if (b.alpha < 0.02) return;
      var c = tc, s = 0.78 * (0.62 + 0.38 * SC), lift = b.lift;
      c.save(); c.globalAlpha *= b.alpha;
      c.fillStyle = "rgba(40,28,12," + (0.26 - 0.15 * lift).toFixed(3) + ")";
      c.beginPath(); c.ellipse(b.x + 7 * lift, b.y + 10 * lift, 6 + 7 * lift, 2.4 + 2.2 * lift, 0, 0, TAU); c.fill();
      if (b.pal.glow && b.down) { var g0 = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, 22); g0.addColorStop(0, rgba(b.pal.glow, 0.5)); g0.addColorStop(1, rgba(b.pal.glow, 0)); c.fillStyle = g0; c.beginPath(); c.arc(b.x, b.y, 22, 0, TAU); c.fill(); }
      c.translate(b.x, b.y - 13 * lift); c.rotate(b.lean); c.scale(s, s);
      c.fillStyle = b.pal.tip; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-7, -10, -8.5, -22, -6.5, -33); c.lineTo(6.5, -33); c.bezierCurveTo(8.5, -22, 7, -10, 0, 0); c.fill();
      c.fillStyle = b.pal.ferrule; pill(c, -7, -44, 14, 12, 2.5);
      var g = c.createLinearGradient(-5, 0, 5, 0); g.addColorStop(0, b.pal.h0); g.addColorStop(0.45, b.pal.h1); g.addColorStop(1, b.pal.h2);
      c.fillStyle = g; pill(c, -5, -212, 10, 170, 5);
      c.fillStyle = b.pal.cap; pill(c, -5, -222, 10, 14, 4);
      c.restore();
    }

    // ---------- things that live ----------
    /** Draw finished segments whole and the current one up to its progress. */
    function strokeSegs(c, segs, p) {
      for (var i = 0; i < segs.length; i++) {
        var f = clamp(p - i, 0, 1); if (f <= 0) break;
        var s = segs[i], n = Math.max(1, Math.round((s.length - 1) * f));
        c.beginPath(); c.moveTo(s[0][0], s[0][1]); for (var k = 1; k <= n; k++) c.lineTo(s[k][0], s[k][1]); c.stroke();
      }
    }
    function world(e, pt) { var cs = Math.cos(e.rot || 0), sn = Math.sin(e.rot || 0), sx = (e.flip ? -1 : 1) * (e.s || 1), sy = e.s || 1, x = pt[0] * sx, y = pt[1] * sy; return [e.x + x * cs - y * sn, e.y + x * sn + y * cs]; }
    function drawThing(b, e, per, id) {
      var chain = Promise.resolve();
      e.segs.forEach(function (seg, index) {
        chain = chain.then(function () { return trace(b, seg.map(function (pt) { return world(e, pt); }), per, id, function (f) { e.p = index + f; }); });
      });
      return chain.then(function () { e.p = e.segs.length; });
    }
    function newBird(x, y, s, vx, vy) { return { x: x, y: y, s: s * (0.7 + 0.3 * SC), vx: vx, vy: vy, flip: vx > 0, ph: Math.random() * 6, p: 0, alive: false, a: 1, segs: birdShape(0.9) }; }
    /** A few more birds arrive from outside the picture. */
    function flock() {
      var fromRight = Math.random() < 0.6, y = H * (0.12 + Math.random() * 0.12), n = 3 + Math.floor(Math.random() * 3);
      for (var i = 0; i < n; i++) { var b = newBird(fromRight ? W + 40 + i * 34 : -40 - i * 34, y + (i % 2 ? 1 : -1) * i * 9 + Math.random() * 6, 0.7 + Math.random() * 0.35, (fromRight ? -1 : 1) * (0.045 + Math.random() * 0.012), -0.004); b.p = 2; b.alive = true; birds.push(b); }
    }

    // ---------- the scene ----------
    function build() {
      W = root.clientWidth; H = root.clientHeight; U = Math.min(H, W * 0.72); SC = clamp(W / 1440, 0.5, 1);
      DPR = Math.min(2, window.devicePixelRatio || 1);
      Q = Math.min(DPR, Math.sqrt(4.4e6 / Math.max(1, W * H))); // the washes are soft: they do not need every pixel
      paint.width = Math.round(W * Q); paint.height = Math.round(H * Q); pc.setTransform(Q, 0, 0, Q, 0, 0);
      topc.width = Math.round(W * DPR); topc.height = Math.round(H * DPR); tc.setTransform(DPR, 0, 0, DPR, 0, 0);
      L.far = makeLand("far", mode === "hero" ? 11 : 41); L.mid = makeLand("mid", mode === "hero" ? 23 : 53); L.near = makeLand("near", mode === "hero" ? 37 : 67);
      L.water = makeLayer(W, H * 0.2, 0, H * 0.82, Q);
      jobs = []; autos = []; birds = []; fishes = []; ripples = []; sparks = []; boat = null; ui = {};
      sun = { x: W * (mode === "hero" ? 0.735 : 0.82), y: H * 0.168, r: Math.min(W, H) * 0.044 * (0.75 + 0.25 * SC), p: 0, bloom: 0 };
      if (mode !== "hero") sun.y = L.far.fn(sun.x) - sun.r * 0.2; // the closing picture is a sunset: the sun is half behind the far range
      root.querySelectorAll("[data-scene-card]").forEach(function (el) {
        el.classList.remove("is-real");
        if (!el.offsetParent || el.offsetWidth < 20) return; // hidden on narrow screens
        var name = el.getAttribute("data-scene-card"), pad = 26;
        var box = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, tilt: (parseFloat(getComputedStyle(el).getPropertyValue("--tilt")) || 0) * Math.PI / 180, el: el };
        box.lay = makeLayer(box.w + pad * 2, box.h + pad * 2, box.x - pad, box.y - pad, DPR);
        ui[name] = box;
      });
      var rand = seeded(5), mw = Math.round(W * 1.6), mh = Math.round(H * 0.22), mc = document.createElement("canvas"), mx = mc.getContext("2d");
      mc.width = mw; mc.height = mh;
      for (var i = 0; i < 22; i++) {
        var cx = rand() * mw, cy = mh * (0.3 + rand() * 0.45), rx = mw * (0.07 + rand() * 0.12), ry = mh * (0.2 + rand() * 0.24), a = 0.5 + rand() * 0.4;
        [-mw, 0, mw].forEach(function (shift) {
          mx.save(); mx.translate(cx + shift, cy); mx.scale(rx / ry, 1);
          var g = mx.createRadialGradient(0, 0, 0, 0, 0, ry); g.addColorStop(0, rgba(MIST, a)); g.addColorStop(0.55, rgba(MIST, a * 0.45)); g.addColorStop(1, rgba(MIST, 0));
          mx.fillStyle = g; mx.beginPath(); mx.arc(0, 0, ry, 0, TAU); mx.fill(); mx.restore();
        });
      }
      mist = { c: mc, w: mw, h: mh };
      brushes = [new Brush(PALETTES[0]), new Brush(PALETTES[1])];
      brushes[0].x = -70; brushes[0].y = H * 0.56; brushes[0].rest = [W * (SC < 0.7 ? 0.13 : 0.255), H * 0.955];
      brushes[1].x = W + 70; brushes[1].y = H * 0.5; brushes[1].rest = [W * (SC < 0.7 ? 0.87 : 0.745), H * 0.955];
      root.querySelectorAll("[data-scene-verse] span, [data-scene-seal]").forEach(function (el) { el.classList.remove("is-on"); });
    }

    // ---------- the performance ----------
    function wireframe(b, name, id) {
      var box = ui[name];
      if (!box) return Promise.resolve();
      var shapes = cardShapes(name, box.w, box.h), cx = box.w / 2, cy = box.h / 2, cs = Math.cos(box.tilt), sn = Math.sin(box.tilt), chain = Promise.resolve();
      b.busy = true; box.lay.a = 1;
      shapes.forEach(function (shape, index) {
        var pts = dense(shape, 1.5).map(function (p) { var x = p[0] - cx, y = p[1] - cy; return [box.x + cx + x * cs - y * sn, box.y + cy + x * sn + y * cs]; });
        chain = chain.then(function () { return ink(b, box.lay, pts, { r: index === 0 ? 1.5 : 1.15, a: 0.55, dur: Math.max(110, pts.length * 1.05) }, id); });
      });
      return chain.then(function () { return wait(260, id); }).then(function () {
        box.el.classList.add("is-real"); // it turns real
        for (var k = 0; k < 26; k++) { var q = k / 26; spark(box.x + (q < 0.5 ? q * 2 * box.w : (2 - q * 2) * box.w), box.y + (q < 0.5 ? 0 : box.h), k % 3 ? "214,178,94" : RED, 2, 1.3); }
        var t = 0; job(function (dt) { t += dt / 900; box.lay.a = Math.max(0, 1 - t); return t >= 1; }, id);
        b.busy = false;
      });
    }
    function water(b, id) {
      var rand = seeded(71), chain = Promise.resolve();
      for (var i = 0; i < 8; i++) (function (i) {
        var y = H * (0.875 + rand() * 0.095), x0 = W * (0.3 + rand() * 0.22), len = (70 + rand() * 190) * SC, pts = dense([[x0, y], [x0 + len * 0.5, y + (rand() - 0.5) * 3], [x0 + len, y]], 1.6);
        if (i % 2) pts.reverse();
        chain = chain.then(function () { return ink(b, L.water, pts, { r: 0.95, a: 0.2, taper: true, dur: 150 + len * 0.7 }, id); });
      })(i);
      return chain;
    }
    function sail(b, id) {
      boat = { x: W * 0.43, y: H * 0.918, s: 1.3 * (0.65 + 0.35 * SC), p: 0, alive: false, a: 1, segs: BOAT, t: 0 };
      return drawThing(b, boat, 230, id).then(function () { boat.alive = true; ripples.push({ x: boat.x, y: boat.y + 8, r: 16, a: 0.5 }); });
    }
    function rise(b, id) {
      var pts = [];
      for (var i = 0; i <= 64; i++) { var a = -2.2 + (TAU * i) / 64; pts.push([sun.x + Math.cos(a) * sun.r, sun.y + Math.sin(a) * sun.r]); }
      return trace(b, pts, 900, id, function (f) { sun.p = f; }).then(function () {
        spark(sun.x, sun.y, RED, 14, 1.4);
        var t = 0; job(function (dt) { t += dt / 1500; sun.bloom = ease(Math.min(1, t)); return t >= 1; }, id);
      });
    }
    function threeBirds(b, id) {
      var spots = [[0.6, 0.2, 0.95], [0.632, 0.172, 0.8], [0.662, 0.206, 0.88]], chain = Promise.resolve();
      spots.forEach(function (spot, k) {
        chain = chain.then(function () {
          var bird = newBird(W * spot[0], H * spot[1], spot[2], -0.05 - k * 0.004, -0.006);
          birds.push(bird);
          return drawThing(b, bird, 130, id).then(function () { wait(350 + (spots.length - k) * 160, id).then(function () { bird.alive = true; }, function () {}); });
        });
      });
      return chain;
    }
    function pavilion(b, id) {
      var px = W * 0.845, e = { x: px, y: L.mid.fn(px) + 2, s: 0.95 * (0.7 + 0.3 * SC) }, chain = Promise.resolve();
      PAVILION.forEach(function (seg) { chain = chain.then(function () { return ink(b, L.mid, dense(seg.map(function (p) { return world(e, p); }), 1.2), { r: 1.05, a: 0.7, dur: 150 }, id); }); });
      return chain;
    }
    /** The inscription appears character by character, then the seal is pressed under it. */
    function sign(b, id) {
      var verse = root.querySelector("[data-scene-verse]"), seal = root.querySelector("[data-scene-seal]");
      if (!verse || !verse.offsetParent) return Promise.resolve();
      var base = root.getBoundingClientRect(), chain = Promise.resolve();
      Array.prototype.forEach.call(verse.querySelectorAll("span"), function (span) {
        chain = chain.then(function () { var r = span.getBoundingClientRect(); span.classList.add("is-on"); return glide(b, r.left - base.left + r.width * 0.6, r.top - base.top + r.height * 0.7, id, 150); });
      });
      return chain.then(function () { return wait(350, id); }).then(function () {
        if (!seal) return;
        var r = seal.getBoundingClientRect(); seal.classList.add("is-on"); spark(r.left - base.left + r.width / 2, r.top - base.top + r.height / 2, RED, 12, 1);
      });
    }
    function perform(id) {
      var A = brushes[0], B = brushes[1], mid = W * 0.5, quick = mode === "hero" ? 1 : 0.55;
      A.busy = B.busy = true;
      return wait(mode === "hero" ? 900 : 200, id)
        // the far range, from both edges towards the middle
        .then(function () { return Promise.all([ridge(A, L.far, -MARGIN, mid, 2400 * quick, id), ridge(B, L.far, W + MARGIN, mid, 2400 * quick, id)]); })
        // the nearer range, from the middle outwards
        .then(function () { return Promise.all([ridge(A, L.mid, mid, -MARGIN, 2300 * quick, id), ridge(B, L.mid, mid, W + MARGIN, 2300 * quick, id)]); })
        // the rocks in front
        .then(function () { return Promise.all([ridge(A, L.near, -MARGIN, W * 0.36, 1400 * quick, id), ridge(B, L.near, W + MARGIN, W * 0.72, 1300 * quick, id)]); })
        // water and a boat for one brush; the sun and three birds for the other
        .then(function () { return Promise.all([water(A, id).then(function () { return sail(A, id); }), rise(B, id).then(function () { return threeBirds(B, id); })]); })
        // two wireframes that turn into the real thing
        .then(function () { return Promise.all([wireframe(A, "win", id), wait(450, id).then(function () { return wireframe(B, "phone", id); })]); })
        // a pavilion small enough to be found rather than shown; the inscription and the seal
        .then(function () { A.busy = B.busy = true; return Promise.all([pavilion(B, id), mode === "hero" ? sign(A, id) : Promise.resolve()]); })
        .then(function () { return Promise.all([glide(A, A.rest[0], A.rest[1], id, 900), glide(B, B.rest[0], B.rest[1], id, 900)]); })
        .then(function () { A.busy = B.busy = false; finished = true; });
    }
    // Afterwards a brush adds something now and then, and whenever the picture is clicked.
    function addBird(b, x, y, id) {
      b.busy = true;
      var bird = newBird(x, y, 0.8 + Math.random() * 0.3, (x > W / 2 ? -1 : 1) * (0.05 + Math.random() * 0.012), -0.007);
      birds.push(bird);
      return drawThing(b, bird, 130, id).then(function () { spark(x, y, INK, 5, 0.8); return wait(260, id); }).then(function () { bird.alive = true; return glide(b, b.rest[0], b.rest[1], id, 800); }).then(function () { b.busy = false; });
    }
    function addFish(b, x, y, id) {
      b.busy = true;
      var fish = { x: x, y: y, s: 0.75 + 0.25 * SC, rot: 0, flip: Math.random() < 0.5, p: 0, alive: false, a: 1, fill: 0, t: 0, segs: FISH };
      fishes.push(fish);
      return drawThing(b, fish, 240, id).then(function () { ripples.push({ x: x, y: y, r: 12, a: 0.55 }); spark(x, y, "214,96,52", 8, 0.9); fish.alive = true; return glide(b, b.rest[0], b.rest[1], id, 800); }).then(function () { b.busy = false; });
    }
    function inWater(x, y) { return y > H * 0.865 && x > W * 0.27 && x < W * 0.75; }
    root.addEventListener("click", function (event) {
      if (!finished || event.target.closest("a, button, summary, input")) return;
      var box = root.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top, id = run;
      var free = brushes.filter(function (b) { return !b.busy; }).sort(function (a, b) { return Math.abs(a.x - x) - Math.abs(b.x - x); })[0];
      if (!free) return;
      (inWater(x, y) ? addFish(free, x, y, id) : addBird(free, x, Math.min(y, H * 0.6), id)).catch(function () {});
    });
    if (window.matchMedia && window.matchMedia("(hover: hover)").matches) {
      root.addEventListener("pointermove", function (event) { var box = root.getBoundingClientRect(); pointer.tx = (event.clientX - box.left) / box.width; pointer.ty = (event.clientY - box.top) / box.height; });
    }

    // ---------- every frame ----------
    function step(dt) {
      var i;
      for (i = jobs.length - 1; i >= 0; i--) { var j = jobs[i]; if (j.id !== run) { jobs.splice(i, 1); j.reject(new Error("restart")); } else if (j.step(dt)) { jobs.splice(i, 1); j.resolve(); } }
      for (i = autos.length - 1; i >= 0; i--) {
        var a = autos[i], n = a.pts.length - 1; a.t = Math.min(1, a.t + dt / a.dur);
        for (var target = Math.round(a.t * n); a.i <= target; a.i++) { var k = a.i / Math.max(1, n); dab(a.x, a.pts[a.i][0], a.pts[a.i][1], a.r * (1 - 0.75 * k), a.a * (1 - 0.5 * k), a.rgb); }
        if (a.t >= 1) autos.splice(i, 1);
      }
      pointer.x += (pointer.tx - pointer.x) * 0.06; pointer.y += (pointer.ty - pointer.y) * 0.06;
      for (i = birds.length - 1; i >= 0; i--) { var b = birds[i]; if (!b.alive) continue; b.ph += dt * 0.017; b.x += b.vx * dt; b.y += b.vy * dt + Math.sin(b.ph * 0.31) * 0.012 * dt; b.segs = birdShape(0.2 + 0.95 * Math.sin(b.ph)); if (b.x < -80 || b.x > W + 80 || b.y < -60) birds.splice(i, 1); }
      for (i = fishes.length - 1; i >= 0; i--) { var f = fishes[i]; if (!f.alive) continue; f.t += dt; f.fill = Math.min(1, f.fill + dt / 700); f.x += (f.flip ? -1 : 1) * 0.028 * dt; f.rot = Math.sin(f.t * 0.008) * 0.14; if (f.t > 5200) f.a = Math.max(0, f.a - dt / 900); if (f.a <= 0) fishes.splice(i, 1); }
      if (boat && boat.alive) {
        boat.t += dt; boat.x += 0.0075 * dt; boat.rot = Math.sin(boat.t * 0.0016) * 0.025;
        if (Math.floor(boat.t / 2100) !== Math.floor((boat.t - dt) / 2100)) ripples.push({ x: boat.x - 22, y: boat.y + 8, r: 14, a: 0.42 });
        if (boat.x > W * 0.7) boat.a = Math.max(0, boat.a - dt / 1500);
        if (boat.a <= 0) { boat.x = W * 0.33; boat.a = 0.001; boat.back = true; }
        if (boat.back) { boat.a = Math.min(1, boat.a + dt / 1800); if (boat.a >= 1) boat.back = false; }
      }
      for (i = ripples.length - 1; i >= 0; i--) { var r = ripples[i]; r.r += dt * 0.017; r.a -= dt / 5200; if (r.a <= 0) ripples.splice(i, 1); }
      for (i = sparks.length - 1; i >= 0; i--) { var s = sparks[i]; s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.00008 * dt; if (s.life > s.max) sparks.splice(i, 1); }
      brushes.forEach(function (br, index) {
        var vx = (br.x - br.px) / Math.max(1, dt); br.px = br.x;
        br.lean += ((index ? -0.46 : 0.5) + clamp(-vx * 0.5, -0.5, 0.5) - br.lean) * 0.1;
        br.lift += ((br.down ? 0 : 1) - br.lift) * 0.22; br.down = false;
        if (!br.busy && !instant) { br.x += (br.rest[0] - br.x) * 0.02; br.y += (br.rest[1] + Math.sin(clock * 0.0012 + index * 2) * 5 - br.y) * 0.02; }
      });
    }
    function render() {
      var sc = clamp(-root.getBoundingClientRect().top / Math.max(1, H), 0, 1), ox = pointer.x - 0.5, oy = pointer.y - 0.5, i;
      pc.clearRect(0, 0, W, H);
      function land(lay, depth, drop) { pc.drawImage(lay.c, -MARGIN - ox * depth, -oy * depth * 0.4 + sc * drop, W + 2 * MARGIN, H + 30); }
      function fog(y, speed, a, phase) { var x = -((((clock * speed) / 1000 + phase) % mist.w) + mist.w) % mist.w - ox * 30; pc.globalAlpha = a; pc.drawImage(mist.c, x, y, mist.w, mist.h); pc.drawImage(mist.c, x + mist.w, y, mist.w, mist.h); pc.globalAlpha = 1; }
      if (sun.bloom > 0) {
        var sr = sun.r * (0.2 + 0.8 * sun.bloom), halo = pc.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, sr * 2.4);
        halo.addColorStop(0, rgba(RED, 0.2 * sun.bloom)); halo.addColorStop(1, rgba(RED, 0)); pc.fillStyle = halo; pc.beginPath(); pc.arc(sun.x, sun.y, sr * 2.4, 0, TAU); pc.fill();
        var disc = pc.createRadialGradient(sun.x - sr * 0.2, sun.y - sr * 0.2, sr * 0.1, sun.x, sun.y, sr);
        disc.addColorStop(0, rgba("206,74,54", 0.95 * sun.bloom)); disc.addColorStop(0.82, rgba(RED, 0.9 * sun.bloom)); disc.addColorStop(1, rgba(RED, 0.55 * sun.bloom)); pc.fillStyle = disc; pc.beginPath(); pc.arc(sun.x, sun.y, sr, 0, TAU); pc.fill();
      }
      if (sun.p > 0 && sun.bloom < 1) { pc.strokeStyle = rgba(RED, 0.8 * (1 - sun.bloom)); pc.lineWidth = 2.2; pc.lineCap = "round"; pc.beginPath(); pc.arc(sun.x, sun.y, sun.r, -2.2, -2.2 + TAU * sun.p); pc.stroke(); }
      land(L.far, 8, 46); fog(H * 0.585, 7, 0.92, 0);
      land(L.mid, 16, 26); fog(H * 0.735, -10, 0.95, mist.w * 0.4);
      pc.drawImage(L.water.c, 0, H * 0.82, W, H * 0.2);
      // the sun on the water
      if (sun.bloom > 0.5 && inWater(sun.x, H * 0.9)) for (i = 0; i < 6; i++) { var gl = 0.5 + 0.5 * Math.sin(clock * 0.0016 + i * 1.7), ww = (30 - i * 3.4) * (0.7 + 0.3 * gl) * SC; pc.strokeStyle = rgba(RED, (0.3 - i * 0.035) * (0.45 + 0.55 * gl) * sun.bloom); pc.lineWidth = 1.6; pc.lineCap = "round"; pc.beginPath(); pc.moveTo(sun.x - ww + Math.sin(clock * 0.001 + i) * 3, H * 0.888 + i * 7.5); pc.lineTo(sun.x + ww + Math.sin(clock * 0.0013 + i) * 3, H * 0.888 + i * 7.5); pc.stroke(); }
      pc.lineCap = "round"; pc.lineJoin = "round";
      ripples.forEach(function (r) { pc.strokeStyle = rgba(INK, r.a * 0.5); pc.lineWidth = 1; pc.beginPath(); pc.ellipse(r.x, r.y, r.r, r.r * 0.2, 0, 0, TAU); pc.stroke(); });
      fishes.forEach(function (f) {
        pc.save(); pc.translate(f.x, f.y); pc.rotate(f.rot); pc.scale((f.flip ? -1 : 1) * f.s, f.s);
        if (f.fill > 0) { pc.fillStyle = rgba("214,96,52", 0.85 * f.fill * f.a); FISH.forEach(function (seg) { pc.beginPath(); seg.forEach(function (p, k) { if (k) pc.lineTo(p[0], p[1]); else pc.moveTo(p[0], p[1]); }); pc.fill(); }); }
        pc.strokeStyle = rgba(INK, 0.85 * f.a); pc.lineWidth = 1.5; strokeSegs(pc, FISH, f.p); pc.restore();
      });
      if (boat) { pc.save(); pc.translate(boat.x, boat.y + (boat.alive ? Math.sin(boat.t * 0.002) * 1.2 : 0)); pc.rotate(boat.rot || 0); pc.scale(boat.s, boat.s); pc.strokeStyle = rgba(INK, 0.9 * boat.a); pc.lineWidth = 1.8; strokeSegs(pc, BOAT, boat.p); if (boat.p > 3.9) dab(pc, 20, -11.6, 1.9, 0.9 * boat.a, INK); pc.restore(); }
      land(L.near, 30, 0); fog(H * 0.875, 13, 0.5, mist.w * 0.7);
      // the wireframes before they turn real
      Object.keys(ui).forEach(function (name) { var u = ui[name].lay; if (u.a > 0.01) { pc.globalAlpha = u.a; pc.drawImage(u.c, u.ox, u.oy, u.w, u.h); pc.globalAlpha = 1; } });
      birds.forEach(function (b) { pc.save(); pc.translate(b.x, b.y); pc.scale((b.flip ? -1 : 1) * b.s, b.s); pc.strokeStyle = rgba(INK, 0.86 * b.a); pc.lineWidth = 1.9; strokeSegs(pc, b.segs, b.p); pc.restore(); });
      tc.clearRect(0, 0, W, H);
      sparks.forEach(function (s) { dab(tc, s.x, s.y, s.r, 0.8 * (1 - s.life / s.max), s.rgb); });
      tc.globalAlpha = 1 - sc; brushes.forEach(drawBrush); tc.globalAlpha = 1;
    }
    function frame(now) {
      var dt = Math.min(48, now - last || 16); last = now;
      if (reduced) { if (started && dirty) { render(); dirty = false; } } // the finished picture, painted once
      else if (!document.hidden && onScreen && started) {
        clock += dt; step(dt);
        if (finished && !reduced && !brushes[0].busy && !brushes[1].busy) {
          nextFlock -= dt; nextIdle -= dt;
          if (nextFlock < 0) { flock(); nextFlock = 15000 + Math.random() * 12000; }
          if (nextIdle < 0) {
            var b = brushes[Math.random() < 0.5 ? 0 : 1], id = run; nextIdle = 11000 + Math.random() * 8000;
            (Math.random() < 0.3 ? addFish(b, W * (0.36 + Math.random() * 0.3), H * (0.89 + Math.random() * 0.07), id) : addBird(b, W * (0.14 + Math.random() * 0.72), H * (0.13 + Math.random() * 0.12), id)).catch(function () {});
          }
        }
        render();
      }
      requestAnimationFrame(frame);
    }
    /** Paint from the first stroke, or the finished picture at once. */
    function play(atOnce) {
      var id = ++run;
      jobs.forEach(function (j) { j.reject(new Error("restart")); });
      build(); finished = false; started = true; nextFlock = 16000; nextIdle = 11000;
      if (atOnce) {
        instant = true;
        perform(id).then(function () {
          instant = false;
          brushes.forEach(function (b) { b.x = b.rest[0]; b.y = b.rest[1]; b.alpha = 1; });
          if (!reduced) birds.forEach(function (b) { b.alive = true; });
          dirty = true;
        }, function () {});
      } else perform(id).catch(function () {});
    }
    var resizing;
    window.addEventListener("resize", function () { if (!started || (root.clientWidth === W && root.clientHeight === H)) return; clearTimeout(resizing); resizing = setTimeout(function () { play(true); }, 250); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
        if (onScreen && !started && entries[0].intersectionRatio >= (mode === "hero" ? 0 : 0.3)) play(reduced || atOnceAlways);
      }, { threshold: [0, 0.3] }).observe(root);
    } else play(true);
    requestAnimationFrame(frame);
  }

  function start() { Array.prototype.forEach.call(document.querySelectorAll("[data-scene]"), scene); }
  // The inscription is set in the hand font: wait for it so the brush lands on the right characters.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start, start);
  else start();
})();
