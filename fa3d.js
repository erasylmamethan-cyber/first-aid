/* fa3d.js — 3D-сцены первой помощи для приложения «Первая помощь».

   Тело собирается кодом из примитивов, поэтому движок весит килобайты и работает офлайн.
   Поверх него — слой настоящих костей (грудина, рёбра, ключицы, лопатки), снятых из
   анатомического атласа: по ним размечено место для ладони.

   Геометрия костей: Z-Anatomy, CC BY-SA 4.0 (через ctzurcanu/human-atlas, модель male-detail).
   Производная геометрия в bones.bin распространяется под той же лицензией.

   Система координат сцены: X — вдоль тела, голова при -X; Y — вверх; Z — вправо-влево.
   Все размеры в метрах. */
(function () {
'use strict';

/* ============================ матрицы ============================ */
function mul(a, b, o) {
  o = o || new Float32Array(16);
  for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
    o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
  }
  return o;
}
function perspective(fovy, aspect, near, far) {
  var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0]);
}
function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0]/l, v[1]/l, v[2]/l]; }
function sub(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
function cross(a, b) { return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
function lookAt(eye, at, up) {
  var z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0]*eye[0]+x[1]*eye[1]+x[2]*eye[2]),
    -(y[0]*eye[0]+y[1]*eye[1]+y[2]*eye[2]),
    -(z[0]*eye[0]+z[1]*eye[1]+z[2]*eye[2]), 1
  ]);
}
function frame(x, y, z, sx, sy, sz, p) {
  return new Float32Array([
    x[0]*sx, x[1]*sx, x[2]*sx, 0,
    y[0]*sy, y[1]*sy, y[2]*sy, 0,
    z[0]*sz, z[1]*sz, z[2]*sz, 0,
    p[0], p[1], p[2], 1
  ]);
}
function at(p) { return frame([1,0,0], [0,1,0], [0,0,1], 1, 1, 1, p); }
function scaled(p, rx, ry, rz) { return frame([1,0,0], [0,1,0], [0,0,1], rx, ry, rz, p); }
function normalMat(m) {
  var a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  var A = e*i - f*h, B = f*g - d*i, C = d*h - e*g;
  var det = a*A + b*B + c*C; if (!det) det = 1e-6; var id = 1 / det;
  return new Float32Array([
    A*id, B*id, C*id, 0,
    (c*h - b*i)*id, (a*i - c*g)*id, (b*g - a*h)*id, 0,
    (b*f - c*e)*id, (c*d - a*f)*id, (a*e - b*d)*id, 0,
    0, 0, 0, 1
  ]);
}

/* ====================== замеры по атласу ======================
   Снято с модели male-detail (рост 1,744 м). По X и Z — анатомия как есть;
   высота конечностей (Y) задана позой: лежащий человек опирается на пол. */
var A = {
  headBox: [[-0.7559, 0.0644, -0.0724], [-0.5530, 0.2549, 0.0724]],
  thoraxBox: [[-0.5032, 0.0705, -0.1416], [-0.1131, 0.2800, 0.1416]],
  shoulder: [-0.4602, 0.115, 0.1986],
  elbow:    [-0.1440, 0.052, 0.1986],
  wrist:    [ 0.0870, 0.046, 0.2593],
  hip:      [ 0.0694, 0.082, 0.0902],
  knee:     [ 0.5104, 0.070, 0.0902],
  ankle:    [ 0.8681, 0.058, 0.0766],
  /* нижняя половина тела грудины — место для основания ладони */
  window:   { x: -0.3261, y: 0.2800, lenX: 0.060, widthZ: 0.050 },
  /* мечевидный отросток начинается у нижнего края окна и уходит ниже на 2,2 см */
  xiphoid:  { x: -0.2850, y: 0.2770, lenX: 0.022, widthZ: 0.022 }
};

/* ============================ геометрия ============================ */
function cylinderMesh(seg) {
  var pos = [], nrm = [], idx = [];
  for (var i = 0; i <= seg; i++) {
    var a = i / seg * Math.PI * 2, cx = Math.cos(a), sz = Math.sin(a);
    pos.push(cx, 0, sz, cx, 1, sz); nrm.push(cx, 0, sz, cx, 0, sz);
  }
  for (var j = 0; j < seg; j++) { var o = j * 2; idx.push(o, o+1, o+2, o+2, o+1, o+3); }
  return { pos: pos, nrm: nrm, idx: idx };
}
function sphereMesh(lat, lon) {
  var pos = [], nrm = [], idx = [];
  for (var i = 0; i <= lat; i++) {
    var th = i / lat * Math.PI, st = Math.sin(th), ct = Math.cos(th);
    for (var j = 0; j <= lon; j++) {
      var ph = j / lon * Math.PI * 2, x = st * Math.cos(ph), y = ct, z = st * Math.sin(ph);
      pos.push(x, y, z); nrm.push(x, y, z);
    }
  }
  for (var a = 0; a < lat; a++) for (var b = 0; b < lon; b++) {
    var p = a * (lon + 1) + b, q = p + lon + 1;
    idx.push(p, p+1, q, p+1, q+1, q);
  }
  return { pos: pos, nrm: nrm, idx: idx };
}
function boxMesh() {
  var f = [
    [[-1,-1,-1],[-1,-1, 1],[-1, 1, 1],[-1, 1,-1], [-1,0,0]],
    [[ 1,-1,-1],[ 1, 1,-1],[ 1, 1, 1],[ 1,-1, 1], [ 1,0,0]],
    [[-1,-1,-1],[ 1,-1,-1],[ 1,-1, 1],[-1,-1, 1], [0,-1,0]],
    [[-1, 1,-1],[-1, 1, 1],[ 1, 1, 1],[ 1, 1,-1], [0, 1,0]],
    [[-1,-1,-1],[-1, 1,-1],[ 1, 1,-1],[ 1,-1,-1], [0,0,-1]],
    [[-1,-1, 1],[ 1,-1, 1],[ 1, 1, 1],[-1, 1, 1], [0,0, 1]]
  ];
  var pos = [], nrm = [], idx = [], o = 0;
  for (var i = 0; i < 6; i++) {
    var n = f[i][4];
    for (var v = 0; v < 4; v++) { pos.push(f[i][v][0], f[i][v][1], f[i][v][2]); nrm.push(n[0], n[1], n[2]); }
    idx.push(o, o+1, o+2, o, o+2, o+3); o += 4;
  }
  return { pos: pos, nrm: nrm, idx: idx };
}
function planeMesh(s) {
  return { pos: [-s,0,-s, s,0,-s, -s,0,s, s,0,s], nrm: [0,1,0, 0,1,0, 0,1,0, 0,1,0], idx: [0,2,1, 1,2,3] };
}

/* ============================ шейдеры ============================ */
var VS = [
  'attribute vec3 aPos; attribute vec3 aNrm;',
  'uniform mat4 uMVP, uNM; uniform float uGrow;',
  'varying vec3 vN;',
  'void main(){',
  '  vN = normalize((uNM * vec4(aNrm,0.0)).xyz);',
  '  gl_Position = uMVP * vec4(aPos + aNrm * uGrow, 1.0);',
  '}'
].join('\n');
var FS = [
  'precision mediump float;',
  'uniform vec3 uColor, uLight; uniform float uFlat, uAlpha;',
  'varying vec3 vN;',
  'void main(){',
  '  if(uFlat > 0.5){ gl_FragColor = vec4(uColor, uAlpha); return; }',
  '  vec3 n = normalize(vN);',
  '  float d = max(dot(n, normalize(uLight)), 0.0);',
  '  float hemi = 0.5 + 0.5 * n.y;',
  '  vec3 amb = mix(vec3(0.42,0.45,0.50), vec3(0.88,0.90,0.94), hemi);',
  '  vec3 col = uColor * (amb * 0.55 + d * 0.78);',
  '  col += uColor * pow(d, 18.0) * 0.18;',
  '  gl_FragColor = vec4(col, uAlpha);',
  '}'
].join('\n');

function compile(gl, type, src) {
  var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

/* ============================ рендер ============================ */
function Renderer(canvas) {
  var gl = canvas.getContext('webgl', { antialias: true, alpha: true })
        || canvas.getContext('experimental-webgl', { antialias: true, alpha: true });
  if (!gl) throw new Error('no webgl');
  this.gl = gl; this.canvas = canvas;
  var p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNrm');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  this.p = p; this.u = {};
  ['uMVP','uNM','uColor','uLight','uFlat','uAlpha','uGrow'].forEach(function (n) {
    this.u[n] = gl.getUniformLocation(p, n);
  }, this);
  gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  this.meshes = {};
  this.add('cyl', cylinderMesh(20));
  this.add('sph', sphereMesh(18, 24));
  this.add('flr', planeMesh(6));
  this.add('box', boxMesh());
}
Renderer.prototype.add = function (name, g) {
  this.addTyped(name, new Float32Array(g.pos), new Float32Array(g.nrm), new Uint16Array(g.idx));
};
Renderer.prototype.addTyped = function (name, pos, nrm, idx) {
  var gl = this.gl;
  var m = { pos: gl.createBuffer(), nrm: gl.createBuffer(), idx: gl.createBuffer(), n: idx.length };
  gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, m.nrm); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  this.meshes[name] = m;
  return m;
};
Renderer.prototype.draw = function (name, model, vp, color, opt) {
  opt = opt || {};
  var gl = this.gl, m = this.meshes[name], u = this.u;
  if (!m) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, m.nrm); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
  gl.uniformMatrix4fv(u.uMVP, false, mul(vp, model));
  gl.uniformMatrix4fv(u.uNM, false, normalMat(model));
  gl.uniform3fv(u.uColor, color);
  gl.uniform1f(u.uFlat, opt.flat ? 1 : 0);
  gl.uniform1f(u.uAlpha, opt.alpha == null ? 1 : opt.alpha);
  gl.uniform1f(u.uGrow, opt.grow || 0);
  gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
};

/* ============================ палитра ============================
   Светлота подобрана так, чтобы части различались и в оттенках серого:
   кости заметно светлее тела, спасатель темнее, метки держатся контуром и формой. */
var COL = {
  bg:       [0.914, 0.933, 0.957],
  floor:    [0.800, 0.835, 0.878],
  victim:   [0.918, 0.859, 0.792],
  victimD:  [0.839, 0.761, 0.690],
  rescuer:  [0.400, 0.482, 0.584],
  rescuerD: [0.306, 0.388, 0.486],
  hands:    [0.886, 0.800, 0.722],
  hands2:   [0.741, 0.627, 0.529],
  bone:     [0.961, 0.949, 0.906],
  boneKey:  [0.886, 0.859, 0.792],
  cartilage:[0.824, 0.859, 0.871],
  zoneOk:   [0.976, 0.988, 1.000],
  zoneBad:  [0.400, 0.420, 0.447],
  line:     [0.165, 0.184, 0.212],
  shadow:   [0.471, 0.514, 0.569]
};

/* ============================ кости ============================ */
var BONES = null, BONES_PENDING = null;
function parseBones(buf) {
  var dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'FA3B') throw new Error('bones.bin: не тот формат');
  var off = 4, count = dv.getUint32(off, true); off += 4;
  var groups = [];
  for (var g = 0; g < count; g++) {
    var nl = dv.getUint8(off); off += 1;
    var name = ''; for (var i = 0; i < nl; i++) name += String.fromCharCode(u8[off + i]);
    off += nl;
    var vc = dv.getUint32(off, true); off += 4;
    var tc = dv.getUint32(off, true); off += 4;
    var pos = new Float32Array(buf.slice(off, off + vc * 12)); off += vc * 12;
    var n16 = new Int16Array(buf.slice(off, off + vc * 6)); off += vc * 6;
    var i32 = new Uint32Array(buf.slice(off, off + tc * 12)); off += tc * 12;
    var nrm = new Float32Array(vc * 3);
    for (var k = 0; k < vc * 3; k++) nrm[k] = n16[k] / 32767;
    var idx = new Uint16Array(tc * 3);
    for (var t = 0; t < tc * 3; t++) idx[t] = i32[t];
    groups.push({ name: name, pos: pos, nrm: nrm, idx: idx, tris: tc });
  }
  return groups;
}
function b64ToBuffer(s) {
  var bin = atob(s), n = bin.length, u8 = new Uint8Array(n);
  for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}
/* Принимает и .bin, и .json с полем data в base64: некоторые хостинги
   не отдают произвольные двоичные файлы. */
function loadBones(url) {
  if (BONES) return Promise.resolve(BONES);
  if (!BONES_PENDING) {
    BONES_PENDING = fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ': ' + r.status);
      var ct = (r.headers.get('content-type') || '').toLowerCase();
      if (/\.json($|\?)/.test(url) || ct.indexOf('json') >= 0) {
        return r.json().then(function (j) { return b64ToBuffer(j.data); });
      }
      return r.arrayBuffer();
    }).then(function (b) { BONES = parseBones(b); return BONES; });
  }
  return BONES_PENDING;
}
/* группы, которые двигаются вместе с грудиной при нажатии */
var PRESS_FULL = { sternumBody: 1, xiphoid: 1, manubrium: 0.45, cartilage: 0.7 };
var PRESS_RIB = 0.35;   /* рёбра не вдавливаются, а поворачиваются — сдвигаем меньше */

/* ============================ кисть ============================
   Кисть собирается из тех же примитивов. Пропорции фаланг 1 : 0,62 : 0,45,
   длины пальцев и ладони — средние для взрослого.
   cfg: heel — точка основания ладони (та, что стоит на грудине),
        f — куда смотрят пальцы, u — наружу от тыльной стороны (от груди),
        side — 1 для правой кисти, -1 для левой,
        lift — на сколько приподняты пальцы (0 — прямо, 1 — заметно вверх),
        curl — на сколько пальцы загибаются вниз (для верхней кисти, обхватывающей нижнюю),
        k — общий масштаб (1 — взрослый). */
var FINGER_LEN = [0.075, 0.085, 0.080, 0.062];   /* указательный … мизинец */
var FINGER_OFF = [-0.030, -0.010, 0.012, 0.033]; /* разнос у основания */
var PHAL = [1, 0.62, 0.45];

function addScaled(p, v, s) { return [p[0]+v[0]*s, p[1]+v[1]*s, p[2]+v[2]*s]; }
function rotAbout(v, axis, ang) {           /* поворот вектора вокруг оси (формула Родрига) */
  var c = Math.cos(ang), s = Math.sin(ang), k = cross(axis, v);
  var d = axis[0]*v[0] + axis[1]*v[1] + axis[2]*v[2];
  return [v[0]*c + k[0]*s + axis[0]*d*(1-c),
          v[1]*c + k[1]*s + axis[1]*d*(1-c),
          v[2]*c + k[2]*s + axis[2]*d*(1-c)];
}
function buildHand(cfg, push0) {
  var push = (cfg.alpha == null && !cfg.ghost) ? push0
           : function (q) { if (cfg.alpha != null) q.al = cfg.alpha;
                            if (cfg.ghost) q.ghost = 1; push0(q); };
  var k = cfg.k == null ? 1 : cfg.k;
  var f = norm(cfg.f), u = norm(cfg.u);
  f = norm(sub(f, [u[0]*(f[0]*u[0]+f[1]*u[1]+f[2]*u[2]),
                   u[1]*(f[0]*u[0]+f[1]*u[1]+f[2]*u[2]),
                   u[2]*(f[0]*u[0]+f[1]*u[1]+f[2]*u[2])]));
  var s = norm(cross(f, u));
  var side = cfg.side < 0 ? -1 : 1;
  var sp = [s[0]*side, s[1]*side, s[2]*side];
  var col = cfg.color || COL.hands;
  var heel = cfg.heel;
  var lift = cfg.lift || 0, curl = cfg.curl || 0;

  /* ладонь: основание стоит на опоре, тыльная сторона выше */
  var palmC = addScaled(addScaled(heel, f, 0.048 * k), u, 0.015 * k);
  push({ bx: palmC, r: [0.048*k, 0.012*k, 0.040*k], c: col, basis: [f, u, s] });
  /* возвышение у основания ладони — им и давят на грудину */
  push({ bx: addScaled(addScaled(heel, f, 0.016*k), u, 0.013*k),
         r: [0.022*k, 0.016*k, 0.036*k], c: col, basis: [f, u, s] });

  for (var i = 0; i < 4; i++) {
    var shift = (cfg.offs || 0) * k;
    var root = addScaled(addScaled(addScaled(heel, f, 0.098*k), sp, FINGER_OFF[i]*k + shift), u, 0.014*k);
    var total = FINGER_LEN[i] * k, unit = total / (PHAL[0] + PHAL[1] + PHAL[2]);
    var dir = f;
    if (lift) dir = rotAbout(dir, s, lift * 0.42);          /* пальцы подняты от груди */
    var p = root, r0 = 0.0098 * k;
    for (var j = 0; j < 3; j++) {
      if (curl) dir = rotAbout(dir, s, -curl * (j === 0 ? 0.70 : 0.85));
      var nxt = addScaled(p, dir, unit * PHAL[j]);
      push({ a: p, b: nxt, r: r0 * (1 - j * 0.12), c: col });
      push({ j: nxt, r: r0 * (1 - j * 0.12) * 1.05, c: col });
      p = nxt;
    }
  }
  /* большой палец уходит в сторону ладони */
  var tRoot = addScaled(addScaled(addScaled(heel, f, 0.030*k), sp, -0.040*k), u, 0.016*k);
  var tDir = norm([f[0]*0.72 - sp[0]*0.69, f[1]*0.72 - sp[1]*0.69, f[2]*0.72 - sp[2]*0.69]);
  if (cfg.thumbUp) tDir = rotAbout(tDir, s, 0.5);
  var t1 = addScaled(tRoot, tDir, 0.040*k);
  var tDir2 = rotAbout(tDir, u, 0.5 * side);
  var t2 = addScaled(t1, tDir2, 0.030*k);
  push({ a: tRoot, b: t1, r: 0.0108*k, c: col });
  push({ j: t1, r: 0.0108*k, c: col });
  push({ a: t1, b: t2, r: 0.0096*k, c: col });
  push({ j: t2, r: 0.0096*k, c: col });
  return { palmC: palmC, wrist: addScaled(addScaled(heel, f, -0.012*k), u, 0.026*k) };
}

/* ============================ поза ============================ */
function victim(press) {
  var drop = 0.055 * press;
  var hb = A.headBox, hc = [(hb[0][0]+hb[1][0])/2, (hb[0][1]+hb[1][1])/2, 0];
  return {
    drop: drop,
    headC: hc,
    headR: [(hb[1][0]-hb[0][0])/2 + 0.008, (hb[1][1]-hb[0][1])/2 + 0.008, (hb[1][2]-hb[0][2])/2 + 0.010],
    neck: [-0.520, 0.135, 0],
    chestC: [-0.330, 0.158 - drop * 0.35, 0],
    chestR: [0.205, 0.118 - drop * 0.5, 0.152],
    bellyC: [-0.055, 0.136, 0],
    bellyR: [0.170, 0.102, 0.136],
    shoulderL: [A.shoulder[0], A.shoulder[1], -A.shoulder[2]], shoulderR: A.shoulder,
    elbowL:    [A.elbow[0],    A.elbow[1],    -A.elbow[2]],    elbowR:    A.elbow,
    wristL:    [A.wrist[0],    A.wrist[1],    -A.wrist[2]],    wristR:    A.wrist,
    hipL:      [A.hip[0],      A.hip[1],      -A.hip[2]],      hipR:      A.hip,
    kneeL:     [A.knee[0],     A.knee[1],     -A.knee[2]],     kneeR:     A.knee,
    ankleL:    [A.ankle[0],    A.ankle[1],    -A.ankle[2]],    ankleR:    A.ankle,
    target: [A.window.x, A.window.y - drop, 0]
  };
}
function rescuer(press, target) {
  var dip = 0.052 * press;
  var shoulderC = [target[0] - 0.045, 0.735 - dip, -0.300 + dip * 0.10];
  return {
    hip: [-0.200, 0.300, -0.560],
    kneeFront: [-0.390, 0.062, -0.520], kneeBack: [-0.040, 0.062, -0.545],
    footBack: [0.140, 0.055, -0.555],
    shoulderC: shoulderC,
    shoulderL: [shoulderC[0] - 0.105, shoulderC[1] + 0.010, shoulderC[2] - 0.080],
    shoulderR: [shoulderC[0] + 0.105, shoulderC[1] + 0.010, shoulderC[2] - 0.080],
    neck: [shoulderC[0] + 0.012, shoulderC[1] + 0.080, shoulderC[2] - 0.075],
    head: [shoulderC[0] + 0.030, shoulderC[1] + 0.215, shoulderC[2] - 0.095],
    hands: [target[0], target[1] + 0.052, target[2]]
  };
}

/* ============================ сцена ============================ */
function sceneCompress(t, opt) {
  var phase = (t * 110 / 60) % 1;                   /* 110 нажатий в минуту */
  var press = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  var V = victim(press), R = rescuer(press, V.target);
  var parts = [];
  function bone(a, b, r, c, al) { parts.push({ a: a, b: b, r: r, c: c, al: al }); }
  function ball(p, r, c, al) { parts.push({ j: p, r: r, c: c, al: al }); }
  function blob(p, r, c, al) { parts.push({ e: p, r: r, c: c, al: al }); }

  if (!opt.xray) {
    blob(V.headC, V.headR, COL.victim);
    bone(V.headC, V.neck, 0.060, COL.victim);
    blob(V.chestC, V.chestR, COL.victim);
    blob(V.bellyC, V.bellyR, COL.victim);
  }
  if (!opt.xray) {
  bone(V.shoulderL, V.elbowL, 0.048, COL.victimD); bone(V.elbowL, V.wristL, 0.042, COL.victimD);
  bone(V.shoulderR, V.elbowR, 0.048, COL.victimD); bone(V.elbowR, V.wristR, 0.042, COL.victimD);
  ball(V.elbowL, 0.044, COL.victimD); ball(V.elbowR, 0.044, COL.victimD);
  ball(V.wristL, 0.040, COL.hands);   ball(V.wristR, 0.040, COL.hands);
  bone(V.hipL, V.kneeL, 0.075, COL.victimD); bone(V.kneeL, V.ankleL, 0.055, COL.victimD);
  bone(V.hipR, V.kneeR, 0.075, COL.victimD); bone(V.kneeR, V.ankleR, 0.055, COL.victimD);
  ball(V.kneeL, 0.064, COL.victimD); ball(V.kneeR, 0.064, COL.victimD);
  ball(V.ankleL, 0.050, COL.victimD); ball(V.ankleR, 0.050, COL.victimD);
  }

  /* В разборе по костям корпус спасателя не нужен: он закрывает грудину.
     Кисти остаются — вопрос именно в них. */
  if (!opt.xray) {
    bone(R.kneeFront, R.hip, 0.078, COL.rescuerD);
    bone(R.kneeBack, R.hip, 0.078, COL.rescuerD);
    bone(R.kneeBack, R.footBack, 0.058, COL.rescuerD);
    bone(R.hip, R.shoulderC, 0.104, COL.rescuer);
    bone(R.shoulderC, R.neck, 0.052, COL.rescuer);
    bone(R.neck, R.head, 0.044, COL.rescuer);
    ball(R.hip, 0.090, COL.rescuerD);
    ball(R.shoulderC, 0.098, COL.rescuer);
    ball(R.head, 0.090, COL.rescuer);
  }
  /* Кисти: нижняя основанием ладони стоит на размеченной площадке грудины,
     пальцы подняты и рёбер не касаются; верхняя наложена наискосок и обхватывает нижнюю. */
  var ghost = false;
  if (!opt.noHands) {
  var low = buildHand({
    heel: V.target, f: [0, 0, 1], u: [0, 1, 0], side: 1, lift: 1, ghost: ghost
  }, function (q) { parts.push(q); });
  /* Верхняя кисть: наискосок к нижней, пальцы загнуты и обхватывают её,
     попадая в промежутки между пальцами нижней (по видео пользователя). */
  var upF = rotAbout([0, 0, 1], [0, 1, 0], -0.36);
  var up = buildHand({
    heel: addScaled(addScaled(addScaled(V.target, [0, 1, 0], 0.028), [0, 0, 1], -0.010), [1, 0, 0], 0.006),
    f: upF, u: [0, 1, 0], side: 1, lift: 0.30, curl: 0.80, offs: 0.011,
    thumbUp: true, color: COL.hands2, ghost: ghost
  }, function (q) { parts.push(q); });

  if (!opt.xray) {
    bone(R.shoulderL, up.wrist, 0.052, COL.rescuer);
    bone(R.shoulderR, up.wrist, 0.052, COL.rescuer);
    ball(R.shoulderL, 0.058, COL.rescuer); ball(R.shoulderR, 0.058, COL.rescuer);
    ball(up.wrist, 0.040, COL.hands2);
  }
  }

  parts.sort(function (p, q) { return (p.al == null ? 1 : p.al) < 1 ? 1 : ((q.al == null ? 1 : q.al) < 1 ? -1 : 0); });
  return { parts: parts, V: V, R: R, press: press, phase: phase };
}

/* ============================ отрисовка ============================ */
function drawParts(R, vp, parts, outline) {
  var up = [0,1,0], up2 = [1,0,0];
  for (var i = 0; i < parts.length; i++) {
    var b = parts[i], col = outline ? COL.line : b.c;
    if (b.ghost && !outline) continue;           /* призрачные части — только контур */
    var o = outline ? { flat: 1, grow: b.ghost ? 0.012 : 0.05, alpha: b.al == null ? 1 : b.al }
                    : (b.al == null ? {} : { alpha: b.al });
    if (b.j) R.draw('sph', scaled(b.j, b.r, b.r, b.r), vp, col, o);
    else if (b.bx) {
      R.draw('box', frame(b.basis[0], b.basis[1], b.basis[2], b.r[0], b.r[1], b.r[2], b.bx), vp, col,
             outline ? { flat: 1, grow: b.ghost ? 0.010 : 0.035 } : {});
    }
    else if (b.e) {
      var m = b.basis ? frame(b.basis[0], b.basis[1], b.basis[2], b.r[0], b.r[1], b.r[2], b.e)
                      : scaled(b.e, b.r[0], b.r[1], b.r[2]);
      R.draw('sph', m, vp, col, o);
    }
    else {
      var d = sub(b.b, b.a), L = Math.hypot(d[0], d[1], d[2]) || 1e-5;
      var y = [d[0]/L, d[1]/L, d[2]/L];
      var x = norm(cross(Math.abs(y[1]) > 0.9 ? up2 : up, y)), z = cross(x, y);
      R.draw('cyl', frame(x, y, z, b.r, L, b.r, b.a), vp, col, o);
    }
  }
}
function drawShadows(R, vp, parts, faint) {
  var gl = R.gl; gl.depthMask(false);
  var k = faint ? 0.45 : 1;
  for (var i = 0; i < parts.length; i++) {
    var b = parts[i];
    var p = b.j || b.e || b.bx || [(b.a[0]+b.b[0])/2, 0, (b.a[2]+b.b[2])/2];
    var h = (b.j || b.e || b.bx) ? p[1] : (b.a[1]+b.b[1])/2;
    var rr = (b.e || b.bx) ? Math.max(b.r[0], b.r[2]) : b.r;
    var spread = rr * 1.9 + h * 0.8, fade = Math.max(0, 0.26 - h * 0.17) * k;
    if (fade > 0.01) R.draw('sph', scaled([p[0], 0.0016, p[2]], spread, 0.0015, spread), vp, COL.shadow, { flat: 1, alpha: fade });
  }
  gl.depthMask(true);
}
function drawBones(R, vp, drop, alpha) {
  if (!BONES) return;
  for (var i = 0; i < BONES.length; i++) {
    var g = BONES[i], key = 'bone:' + g.name;
    if (!R.meshes[key]) R.addTyped(key, g.pos, g.nrm, g.idx);
    var k = PRESS_FULL[g.name];
    if (k == null) k = PRESS_RIB;
    var col = (g.name === 'sternumBody' || g.name === 'xiphoid') ? COL.boneKey
            : (g.name === 'cartilage' ? COL.cartilage : COL.bone);
    R.draw(key, at([0, -drop * k, 0]), vp, col, { alpha: alpha });
  }
}
/* метки: где ставить ладонь и где начинается мечевидный отросток.
   Различаются формой и контуром, а не только цветом. */
function drawZones(R, vp, drop) {
  var w = A.window, x = A.xiphoid;
  R.draw('sph', scaled([w.x, w.y + 0.006 - drop, 0], w.lenX/2, 0.006, w.widthZ/2), vp, COL.line, { flat: 1, grow: 0.09 });
  R.draw('sph', scaled([w.x, w.y + 0.007 - drop, 0], w.lenX/2, 0.006, w.widthZ/2), vp, COL.zoneOk, { alpha: 0.45 });
  R.draw('sph', scaled([x.x, x.y + 0.006 - drop, 0], x.lenX/2, 0.006, x.widthZ/2), vp, COL.line, { flat: 1, grow: 0.09 });
  R.draw('sph', scaled([x.x, x.y + 0.007 - drop, 0], x.lenX/2, 0.006, x.widthZ/2), vp, COL.zoneBad, { flat: 1 });
}

/* ---- подписи поверх сцены: рисуются самим движком, чтобы приложению
       не нужно было ничего знать про проекцию ---- */
var SCENE_LABELS = {
  'hands-adult': function (S) {
    return [
      { at: [A.window.x, A.window.y + 0.012 - S.V.drop, -0.030], text: 'сюда', dx: -34, dy: 34, anchor: 'end' },
      { at: [A.xiphoid.x, A.xiphoid.y + 0.010 - S.V.drop, 0.026], text: 'не сюда', dx: 30, dy: 40, anchor: 'start' }
    ];
  },
  'compress-adult': function (S) {
    return [
      { at: [A.window.x, A.window.y + 0.115 - S.V.drop, 0], text: '5–6 см', dx: -8, dy: -8, anchor: 'end',
        arrowTo: [A.window.x, A.window.y + 0.02 - S.V.drop, 0] }
    ];
  }
};
function labelSvg(items, vp, w, h) {
  var out = '<defs><marker id="fa3dah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" ' +
            'orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#2A2F36"/></marker></defs>';
  var cl = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
  for (var i = 0; i < items.length; i++) {
    var it = items[i], p = window.FA3D.project(vp, it.at, w, h);
    if (it.arrowTo) {
      var q = window.FA3D.project(vp, it.arrowTo, w, h);
      out += '<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + q[0] + '" y2="' + (q[1] - 5) + '" ' +
             'stroke="#2A2F36" stroke-width="3" stroke-linecap="round" marker-end="url(#fa3dah)"/>';
    } else {
      var tx = cl(p[0] + it.dx, 30, w - 30), ty = cl(p[1] + it.dy, 16, h - 8);
      out += '<path d="M' + p[0] + ',' + p[1] + ' L' + tx + ',' + ty + '" stroke="#2A2F36" stroke-width="1.8" fill="none"/>' +
             '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.6" fill="#2A2F36"/>';
      p = [tx, ty];
    }
    var lx = it.arrowTo ? cl(p[0] + it.dx, 30, w - 30) : p[0];
    var ly = it.arrowTo ? cl(p[1] + it.dy, 16, h - 8) : p[1] + 12;
    out += '<text x="' + lx + '" y="' + ly + '" text-anchor="' + it.anchor + '" font-size="12" font-weight="800" ' +
           'fill="#2A2F36" font-family="system-ui,-apple-system,Roboto,sans-serif" paint-order="stroke" ' +
           'stroke="#E9EEF4" stroke-width="3.5">' + it.text + '</text>';
  }
  return out;
}

/* ============================ монтаж ============================ */
/* Стенд для настройки хвата: только две кисти, без тела.
   Камера ставится так же, как в референсном видео — тыльной стороной верхней кисти к зрителю. */
function sceneGrip(t, opt) {
  var parts = [];
  var push = function (q) { parts.push(q); };
  var base = [0, 0, 0];
  var low = buildHand({ heel: base, f: [0, 0, 1], u: [0, 1, 0], side: 1, lift: 1 }, push);
  var upF = rotAbout([0, 0, 1], [0, 1, 0], -(opt.cross == null ? 0.36 : opt.cross));
  var up = buildHand({
    heel: addScaled(addScaled(addScaled(base, [0,1,0], opt.rise == null ? 0.030 : opt.rise),
                              [0,0,1], opt.fwd == null ? -0.010 : opt.fwd), [1,0,0], 0.006),
    f: upF, u: [0, 1, 0], side: 1,
    lift: opt.upLift == null ? 0.30 : opt.upLift,
    curl: opt.upCurl == null ? 0.80 : opt.upCurl,
    offs: opt.offs == null ? 0.011 : opt.offs,
    thumbUp: true, color: COL.hands2
  }, push);
  return { parts: parts, V: { drop: 0, target: base }, R: {}, press: 0, phase: 0, low: low, up: up };
}

/* «Куда ставить руки»: грудь крупным планом, кости, размеченное окно и кисти.
   Спасателя нет — он здесь только мешает. */
function sceneHands(t, opt) {
  return sceneCompress(t, { xray: true, noHands: true });
}

var SCENES = {
  'compress-adult': sceneCompress,
  'hands-adult': sceneHands,
  'grip-adult': sceneGrip
};
/* ракурс и режим по умолчанию для каждой сцены */
var SCENE_VIEW = {
  'compress-adult': { az: -0.30, el: 0.42, dist: 2.6, at: [0.04, 0.24, 0], xray: false },
  'hands-adult':    { az: 0.02, el: 1.40, dist: 0.58, at: [A.window.x + 0.01, A.window.y + 0.02, 0.02], xray: true, bones: true },
  'grip-adult':     { az: -0.15, el: 0.95, dist: 0.60, at: [0, 0.04, 0.075], xray: false }
};

function mount(el, name, o) {
  o = o || {};
  if (!SCENES[name]) return null;
  var canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  if (!el.style.position) el.style.position = 'relative';
  el.appendChild(canvas);
  var ov = null;
  if (SCENE_LABELS[name] && o.labels !== false) {
    ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ov.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none');
    el.appendChild(ov);
  }
  var R;
  try { R = new Renderer(canvas); } catch (e) { el.removeChild(canvas); return null; }
  var gl = R.gl;

  var dv = SCENE_VIEW[name] || {};
  var state = { xray: o.xray == null ? !!dv.xray : !!o.xray, bones: o.bones !== false };
  var az = o.az == null ? (dv.az == null ? -0.30 : dv.az) : o.az;
  var elev = o.el == null ? (dv.el == null ? 0.42 : dv.el) : o.el;
  var dist = o.dist || dv.dist || 2.6;
  var look = (o.at || dv.at || [0.04, 0.24, 0]).slice();
  var dragging = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; lx = e.clientX; ly = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    az -= (e.clientX - lx) * 0.009;
    elev = Math.max(-0.05, Math.min(1.15, elev + (e.clientY - ly) * 0.006));
    lx = e.clientX; ly = e.clientY;
  });
  function stop() { dragging = false; }
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);

  function needBones() {
    if (!o.bonesUrl || BONES) return;
    loadBones(o.bonesUrl).catch(function (e) {
      state.bones = false;
      if (o.onBonesError) o.onBonesError(e);
    });
  }
  if (state.xray) needBones();

  var t0 = performance.now(), raf = 0, live = true, paused = false, tHold = 0;
  function loop(now) {
    if (!live) return;
    if (paused) t0 = now - tHold; else tHold = now - t0;
    var w = el.clientWidth, h = el.clientHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(COL.bg[0], COL.bg[1], COL.bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    var eye = [
      look[0] + dist * Math.cos(elev) * Math.sin(az),
      look[1] + dist * Math.sin(elev),
      look[2] + dist * Math.cos(elev) * Math.cos(az)
    ];
    var vp = mul(perspective(34 * Math.PI/180, (w||1)/(h||1), 0.05, 20), lookAt(eye, look, [0,1,0]));
    gl.uniform3fv(R.u.uLight, [-0.45, 0.82, 0.55]);
    R.draw('flr', at([0,0,0]), vp, COL.floor, {});

    var S = SCENES[name](tHold / 1000, state);
    drawShadows(R, vp, S.parts, state.xray);

    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
    drawParts(R, vp, S.parts, true);
    gl.cullFace(gl.BACK);
    drawParts(R, vp, S.parts, false);
    gl.disable(gl.CULL_FACE);

    if (state.xray && BONES) {
      drawBones(R, vp, S.V.drop, 1);
      drawZones(R, vp, S.V.drop);
      /* Просвечивание: от тела остаётся только тонкий силуэт — заливка забивала кости. */
      if (state.xray) {
        var shells = [[S.V.chestC, S.V.chestR]];
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
        for (var si = 0; si < shells.length; si++) {
          R.draw('sph', scaled(shells[si][0], shells[si][1][0], shells[si][1][1], shells[si][1][2]),
                 vp, COL.line, { flat: 1, grow: 0.018, alpha: 0.65 });
        }
        gl.disable(gl.CULL_FACE);
      }
    }
    if (ov) {
      ov.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      ov.innerHTML = labelSvg(SCENE_LABELS[name](S), vp, w, h);
    }
    if (o.onFrame) o.onFrame(S, vp, w, h, state);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return {
    canvas: canvas,
    stop: function () { live = false; cancelAnimationFrame(raf); },
    setView: function (a, e, d) { az = a; elev = e; if (d) dist = d; },
    setLook: function (target, d) { look = target.slice(); if (d) dist = d; },
    setXray: function (v) { state.xray = !!v; if (v) { state.bones = true; needBones(); } },
    setPaused: function (v) { paused = !!v; },
    state: state
  };
}

function supported() {
  try {
    var c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
  } catch (e) { return false; }
}

window.FA3D = {
  mount: mount, supported: supported, scenes: SCENES, atlas: A, loadBones: loadBones,
  project: function (vp, p, w, h) {
    var x = vp[0]*p[0] + vp[4]*p[1] + vp[8]*p[2] + vp[12];
    var y = vp[1]*p[0] + vp[5]*p[1] + vp[9]*p[2] + vp[13];
    var ww = vp[3]*p[0] + vp[7]*p[1] + vp[11]*p[2] + vp[15];
    return [(x/ww*0.5+0.5)*w, (0.5-y/ww*0.5)*h];
  }
};
})();
