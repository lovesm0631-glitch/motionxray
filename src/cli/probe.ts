// Motion X-Ray — in-page probe. Injected with context.addInitScript BEFORE any page script runs,
// so requestAnimationFrame / matchMedia calls made by the page itself are counted too.
// Everything stays inside window.__mx; Node calls frame(), diff(), animations(), scanStatic(),
// candidates(), media(), rafStats(), pauseControl() through page.evaluate.

export const PROBE_SOURCE = String.raw`
(function () {
  if (window.__mx) return;

  var mx = {
    t0: performance.now(),
    rafCount: 0,
    rafWindowStart: performance.now(),
    rafWindowCount: 0,
    rafPerSec: 0,
    mqCalls: 0,
    reduceMatches: false,
    animEvents: 0,
    transEvents: 0,
    prev: null,
    prevTime: 0
  };
  window.__mx = mx;

  // --- requestAnimationFrame counter -------------------------------------------------------
  try {
    var origRAF = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) {
      mx.rafCount++;
      mx.rafWindowCount++;
      return origRAF(cb);
    };
  } catch (e) {}

  // --- matchMedia: count whether the page's own JS asks about reduced motion ----------------
  try {
    var origMM = window.matchMedia.bind(window);
    mx.reduceMatches = origMM('(prefers-reduced-motion: reduce)').matches;
    window.matchMedia = function (q) {
      var res = origMM(q);
      try {
        if (String(q).indexOf('prefers-reduced-motion') !== -1) {
          mx.mqCalls++;
          if (String(q).indexOf('reduce') !== -1) mx.reduceMatches = res.matches;
        }
      } catch (e) {}
      return res;
    };
  } catch (e) {}

  try {
    window.addEventListener('animationstart', function () { mx.animEvents++; }, true);
    window.addEventListener('transitionrun', function () { mx.transEvents++; }, true);
  } catch (e) {}

  // --- element description helpers ---------------------------------------------------------
  function cssEsc(s) {
    return (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }
  function cssPath(node) {
    if (!node || node.nodeType !== 1) return '';
    if (node.id && document.querySelectorAll('#' + cssEsc(node.id)).length === 1) return '#' + cssEsc(node.id);
    var parts = [];
    var n = node;
    while (n && n.nodeType === 1 && n !== document.documentElement) {
      if (n.id && document.querySelectorAll('#' + cssEsc(n.id)).length === 1) {
        parts.unshift('#' + cssEsc(n.id));
        break;
      }
      var sel = n.tagName.toLowerCase();
      if (n.classList && n.classList.length) {
        var cls = [];
        for (var i = 0; i < n.classList.length && cls.length < 2; i++) {
          if (n.classList[i].indexOf('is-') !== 0 && n.classList[i].length < 30) cls.push(cssEsc(n.classList[i]));
        }
        if (cls.length) sel += '.' + cls.join('.');
      }
      var parent = n.parentElement;
      if (parent) {
        var sibs = [];
        for (var k = 0; k < parent.children.length; k++) if (parent.children[k].tagName === n.tagName) sibs.push(parent.children[k]);
        if (sibs.length > 1) sel += ':nth-of-type(' + (sibs.indexOf(n) + 1) + ')';
      }
      parts.unshift(sel);
      n = n.parentElement;
    }
    var out = parts.join(' > ') || node.tagName.toLowerCase();
    try {
      if (document.querySelectorAll(out).length === 1) return out;
    } catch (e) {}
    return out;
  }
  function accName(node) {
    if (!node || node.nodeType !== 1) return '';
    var aria = node.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim().slice(0, 100);
    var lb = node.getAttribute('aria-labelledby');
    if (lb) {
      var t = lb.split(/\s+/).map(function (id) { var e = document.getElementById(id); return e ? (e.textContent || '').trim() : ''; }).join(' ').trim();
      if (t) return t.slice(0, 100);
    }
    var txt = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt) return txt.slice(0, 100);
    return (node.getAttribute('alt') || node.getAttribute('title') || node.getAttribute('placeholder') || node.getAttribute('value') || node.getAttribute('src') || '').slice(0, 100);
  }
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 };
  }
  function matrixOf(t) {
    if (!t || t === 'none') return [1, 0, 0, 1, 0, 0];
    var m = String(t).match(/matrix(3d)?\(([^)]+)\)/);
    if (!m) return [1, 0, 0, 1, 0, 0];
    var p = m[2].split(',').map(Number);
    if (m[1]) return [p[0], p[1], p[4], p[5], p[12], p[13]];
    return p.slice(0, 6);
  }
  function round(n, d) { var k = Math.pow(10, d == null ? 3 : d); return Math.round(n * k) / k; }

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, META: 1, LINK: 1, HEAD: 1, TITLE: 1, defs: 1, DEFINITION: 1 };
  function isRenderable(el) {
    var tag = el.tagName;
    if (SKIP_TAGS[tag]) return false;
    if (tag === 'DEFS' || tag === 'TITLE' || tag === 'DESC' || tag === 'METADATA') return false;
    return true;
  }

  function snapshot() {
    var map = new Map();
    var all = document.querySelectorAll('body *');
    var max = 1800;
    var n = Math.min(all.length, max);
    var sx = window.scrollX || 0, sy = window.scrollY || 0;
    for (var i = 0; i < n; i++) {
      var el = all[i];
      if (!isRenderable(el)) continue;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      map.set(el, {
        x: r.left + sx, y: r.top + sy, w: r.width, h: r.height,
        t: cs.transform, o: parseFloat(cs.opacity || '1') || 0,
        pos: cs.position,
        animName: cs.animationName, animDur: cs.animationDuration,
        transDur: cs.transitionDuration, transProp: cs.transitionProperty,
        willChange: cs.willChange, scrollBehavior: cs.scrollBehavior
      });
    }
    mx.prev = map;
    mx.prevTime = performance.now();
    mx.elementsScanned = map.size;
    return map.size;
  }

  function animationList() {
    var out = [];
    var anims = [];
    try { anims = document.getAnimations ? document.getAnimations() : []; } catch (e) {}
    for (var i = 0; i < anims.length; i++) {
      var a = anims[i];
      if (!a || a.playState !== 'running') continue;
      var target = null;
      try { target = a.effect && a.effect.target ? a.effect.target : null; } catch (e) {}
      if (!target || target.nodeType !== 1) continue;
      var timing = {};
      try { timing = a.effect.getComputedTiming(); } catch (e) {}
      var dur = timing.duration;
      var durMs = (typeof dur === 'number' && isFinite(dur)) ? dur : null;
      var iters = (typeof timing.iterations === 'number') ? timing.iterations : null;
      var ctor = (a.constructor && a.constructor.name) || 'Animation';
      var pseudo = '';
      try { pseudo = a.effect.pseudoElement || ''; } catch (e) {}
      var source = ctor === 'CSSAnimation' ? 'css' : ctor === 'CSSTransition' ? 'css' : 'waapi';
      var name = ctor === 'CSSAnimation' ? (a.animationName || 'keyframes') : ctor === 'CSSTransition' ? (a.transitionProperty || 'property') : 'waapi';
      var timing2 = a.effect.getTiming ? a.effect.getTiming() : {};
      out.push({
        selector: cssPath(target),
        pseudo: pseudo || null,
        tag: target.tagName.toLowerCase(),
        role: target.getAttribute('role'),
        name: accName(target),
        html: (target.outerHTML || '').replace(/\s+/g, ' ').slice(0, 180),
        rect: rectOf(target),
        scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        animation: {
          name: String(name),
          source: source,
          ctor: ctor,
          durationMs: durMs,
          iterations: iters == null ? null : (iters === Infinity ? null : iters),
          infinite: iters === Infinity,
          delayMs: typeof timing.delay === 'number' && isFinite(timing.delay) ? timing.delay : (typeof timing2.delay === 'number' ? timing2.delay : null),
          easing: timing.easing || timing2.easing || null,
          playState: a.playState,
          currentTime: typeof timing.currentTime === 'number' ? timing.currentTime : null
        }
      });
    }
    return out;
  }

  function isAnchored(el, pos) {
    if (pos === 'fixed' || pos === 'sticky') return true;
    var n = el.parentElement;
    for (var i = 0; i < 10 && n && n !== document.body; i++, n = n.parentElement) {
      var p = getComputedStyle(n).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  }

  // Compare the latest DOM state with the previous snapshot and return what moved.
  function diff() {
    if (!mx.prev) { snapshot(); return { motions: [], animations: animationList(), dt: 0 }; }
    var prev = mx.prev;
    var now = performance.now();
    var dt = now - mx.prevTime;
    var cur = new Map();
    var all = document.querySelectorAll('body *');
    var max = 1800;
    var n = Math.min(all.length, max);
    var sx = window.scrollX || 0, sy = window.scrollY || 0;
    var motions = [];
    for (var i = 0; i < n; i++) {
      var el = all[i];
      if (!isRenderable(el)) continue;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      var rec = {
        x: r.left + sx, y: r.top + sy, w: r.width, h: r.height,
        t: cs.transform, o: parseFloat(cs.opacity || '1') || 0,
        pos: cs.position,
        animName: cs.animationName, animDur: cs.animationDuration,
        transDur: cs.transitionDuration, transProp: cs.transitionProperty,
        willChange: cs.willChange
      };
      cur.set(el, rec);
      var b = prev.get(el);
      if (!b) continue;
      var dx = Math.abs(rec.x - b.x), dy = Math.abs(rec.y - b.y);
      var dw = Math.abs(rec.w - b.w), dh = Math.abs(rec.h - b.h);
      var moved = Math.max(dx, dy);
      var sizeDelta = Math.max(dw, dh);
      var mb = matrixOf(b.t), mc = matrixOf(rec.t);
      var tDelta = 0;
      for (var k = 0; k < 4; k++) tDelta = Math.max(tDelta, Math.abs(mc[k] - mb[k]));
      tDelta = Math.max(tDelta, Math.abs(mc[4] - mb[4]) / 50, Math.abs(mc[5] - mb[5]) / 50);
      var oDelta = Math.abs(rec.o - b.o);
      if (moved >= 1 || sizeDelta >= 1 || tDelta >= 0.01 || oDelta >= 0.05) {
        // Ignore pure sub-pixel slides caused by text reflow: require at least one clear signal.
        var insideViewport = r.bottom > -200 && r.top < window.innerHeight + 200;
        motions.push({
          _el: el,
          selector: cssPath(el),
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role'),
          name: accName(el),
          html: (el.outerHTML || '').replace(/\s+/g, ' ').slice(0, 180),
          rect: rectOf(el),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
          inViewport: insideViewport,
          position: rec.pos,
          anchored: isAnchored(el, rec.pos),
          transformBefore: b.t, transformAfter: rec.t,
          opacityBefore: String(b.o), opacityAfter: String(rec.o),
          transformDelta: round(tDelta, 4),
          movedPx: round(moved, 2),
          sizeDelta: round(sizeDelta, 2),
          opacityDelta: round(oDelta, 3),
          areaShare: round((r.width * r.height) / Math.max(1, window.innerWidth * window.innerHeight), 4),
          computedAnim: { animationName: rec.animName, animationDuration: rec.animDur, transitionDuration: rec.transDur, transitionProperty: rec.transProp, willChange: rec.willChange }
        });
      }
    }
    // Drop children of another moving element: the parent trace already represents the motion.
    var movedEls = motions.map(function (m) { return m._el; });
    var kept = [];
    for (var q = 0; q < motions.length; q++) {
      var parentMoved = false;
      var pa = motions[q]._el.parentElement;
      while (pa && pa !== document.body) {
        if (movedEls.indexOf(pa) !== -1) { parentMoved = true; break; }
        pa = pa.parentElement;
      }
      if (!parentMoved) kept.push(motions[q]);
    }
    for (var z = 0; z < kept.length; z++) delete kept[z]._el;
    mx.prev = cur;
    mx.prevTime = now;
    return { motions: kept, animations: animationList(), dt: round(dt, 0) };
  }

  // Static CSS view: what a CSS-only checker would conclude from the loaded stylesheets.
  function scanStatic() {
    var out = { keyframes: 0, ungatedAnimations: 0, reduceBlocks: 0, sheetsRead: 0, sheetsSkipped: 0 };
    function walk(rules, inReduce) {
      if (!rules) return;
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        var type = rule.type;
        if (type === 4 && rule.cssRules) { // CSSMediaRule
          var cond = '';
          try { cond = rule.conditionText || (rule.media && rule.media.mediaText) || ''; } catch (e) {}
          var isReduce = /prefers-reduced-motion\s*:\s*reduce/i.test(cond);
          if (isReduce) out.reduceBlocks++;
          walk(rule.cssRules, inReduce || isReduce);
        } else if (type === 7) { // CSSKeyframesRule
          out.keyframes++;
        } else if (type === 12 && rule.cssRules) { // CSSSupportsRule / layer
          walk(rule.cssRules, inReduce);
        } else if (rule.style) {
          var an = '';
          try { an = rule.style.animationName || rule.style.animation || ''; } catch (e) {}
          if (an && an !== 'none' && !inReduce) out.ungatedAnimations++;
        }
      }
    }
    var sheets = [];
    try { sheets = Array.prototype.slice.call(document.styleSheets || []); } catch (e) {}
    for (var s = 0; s < sheets.length; s++) {
      try {
        var rules = sheets[s].cssRules;
        if (!rules) { out.sheetsSkipped++; continue; }
        out.sheetsRead++;
        walk(rules, false);
      } catch (e) {
        out.sheetsSkipped++;
      }
    }
    // Inline style attributes with animation: are invisible to linked-CSS checkers, show them as ungated too.
    try {
      var styled = document.querySelectorAll('[style*="animation"]');
      for (var j = 0; j < styled.length; j++) {
        var st = styled[j].style;
        if (st && st.animationName && st.animationName !== 'none') out.ungatedAnimations++;
      }
    } catch (e) {}
    out.verdict = out.ungatedAnimations > 0 ? 'issues' : 'pass';
    return out;
  }

  function isVisible(el) {
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    return true;
  }

  // Hover candidates: links, buttons and common hover-styled cards.
  function hoverCandidates(max) {
    var sels = [
      'a[href]', 'button:not([disabled])', '[role="button"]', 'summary', '[role="tab"]',
      'input[type="submit"]:not([disabled])', 'input[type="button"]:not([disabled])',
      '.card', '[class*="card"]', '[class*="tile"]', '[class*="btn"]', '[class*="-hover"]', '[class*="hover-"]'
    ];
    var seen = new Set();
    var out = [];
    for (var s = 0; s < sels.length && out.length < max; s++) {
      var list = [];
      try { list = document.querySelectorAll(sels[s]); } catch (e) {}
      for (var i = 0; i < list.length && out.length < max; i++) {
        var el = list[i];
        if (seen.has(el)) continue;
        seen.add(el);
        if (!isVisible(el)) continue;
        var tag = el.tagName.toLowerCase();
        var sel = cssPath(el);
        out.push({ selector: sel, tag: tag, name: accName(el), rect: rectOf(el) });
      }
    }
    return out;
  }

  // Click candidates: toggle-style controls that are safe to press twice.
  function clickCandidates(max) {
    var sels = ['button[aria-expanded]', '[role="tab"]', '[data-toggle]', 'summary', 'button[aria-controls]'];
    var seen = new Set();
    var out = [];
    for (var s = 0; s < sels.length && out.length < max; s++) {
      var list = [];
      try { list = document.querySelectorAll(sels[s]); } catch (e) {}
      for (var i = 0; i < list.length && out.length < max; i++) {
        var el = list[i];
        if (seen.has(el)) continue;
        seen.add(el);
        if (!isVisible(el)) continue;
        var txt = (el.innerText || '').trim().toLowerCase();
        // Never click destructive / navigation-looking controls.
        if (/delete|remove|submit|buy|pay|checkout|login|sign ?in|log ?out|삭제|결제|구매|로그인|가입/.test(txt)) continue;
        if (el.closest('a[href]')) continue;
        out.push({ selector: cssPath(el), tag: el.tagName.toLowerCase(), name: accName(el), rect: rectOf(el) });
      }
    }
    return out;
  }

  function gifFrames(buf) {
    var b = new Uint8Array(buf);
    if (b.length < 13) return 0;
    var sig = String.fromCharCode(b[0], b[1], b[2]);
    if (sig !== 'GIF') return 0;
    var p = 13;
    var flags = b[10];
    if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1));
    var frames = 0;
    var guard = 0;
    while (p < b.length && guard++ < 200000) {
      var c = b[p];
      if (c === 0x21) { // extension
        p += 2;
        while (p < b.length && b[p] !== 0) p += b[p] + 1;
        p++;
      } else if (c === 0x2C) { // image descriptor
        frames++;
        var f = b[p + 9];
        p += 10;
        if (f & 0x80) p += 3 * (1 << ((f & 7) + 1));
        p++; // LZW minimum code size
        while (p < b.length && b[p] !== 0) p += b[p] + 1;
        p++;
      } else if (c === 0x3B) break;
      else p++;
    }
    return frames;
  }

  async function probeMedia() {
    var res = { videos: [], audios: [], marquees: [], smil: [], gifs: [] };
    function base(el) {
      return { selector: cssPath(el), tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), name: accName(el), html: (el.outerHTML || '').replace(/\s+/g, ' ').slice(0, 180), rect: rectOf(el), scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) }, viewport: { width: window.innerWidth, height: window.innerHeight } };
    }
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      var o = base(v);
      o.autoplay = v.autoplay || v.hasAttribute('autoplay');
      o.muted = v.muted;
      o.loop = v.loop;
      o.paused = v.paused;
      o.duration = isFinite(v.duration) ? v.duration : null;
      o.currentTime = v.currentTime;
      o.readyState = v.readyState;
      o.poster = !!v.poster;
      res.videos.push(o);
    }
    var auds = document.querySelectorAll('audio');
    for (var a = 0; a < auds.length; a++) {
      var au = auds[a];
      var oa = base(au);
      oa.autoplay = au.autoplay || au.hasAttribute('autoplay');
      oa.paused = au.paused;
      oa.loop = au.loop;
      oa.duration = isFinite(au.duration) ? au.duration : null;
      res.audios.push(oa);
    }
    var mq = document.querySelectorAll('marquee');
    for (var m = 0; m < mq.length; m++) res.marquees.push(base(mq[m]));
    var smilEls = document.querySelectorAll('animate, animateTransform, animateMotion');
    for (var s = 0; s < smilEls.length; s++) {
      var host = smilEls[s].closest('svg') || smilEls[s].parentElement;
      if (host) res.smil.push(base(host));
    }
    var imgs = document.querySelectorAll('img');
    for (var g = 0; g < imgs.length; g++) {
      var img = imgs[g];
      var src = img.currentSrc || img.src || '';
      if (/^data:image\/gif/i.test(src) || /\.gif(\?|#|$)/i.test(src)) {
        var frames = 0;
        try {
          var resp = await fetch(src);
          var buf = await resp.arrayBuffer();
          frames = gifFrames(buf);
        } catch (e) { frames = -1; }
        if (frames !== 1) {
          var og = base(img);
          og.src = src.slice(0, 200);
          og.frames = frames;
          res.gifs.push(og);
        }
      }
    }
    return res;
  }

  function pauseControl() {
    var sel = '[data-pause], [aria-label*="pause" i], [aria-label*="stop" i], [title*="pause" i], [title*="stop" i], [aria-label*="일시정지"], [aria-label*="멈춤"]';
    var list = [];
    try { list = document.querySelectorAll(sel); } catch (e) {}
    for (var i = 0; i < list.length; i++) if (isVisible(list[i])) return true;
    var btns = document.querySelectorAll('button');
    for (var b = 0; b < btns.length; b++) {
      var t = (btns[b].innerText || '').trim().toLowerCase();
      if (/^(pause|stop|일시정지|멈춤|정지)$/.test(t) && isVisible(btns[b])) return true;
    }
    return false;
  }

  function rafStats() {
    var now = performance.now();
    var elapsed = (now - mx.rafWindowStart) / 1000;
    mx.rafPerSec = elapsed > 0 ? round(mx.rafWindowCount / elapsed, 1) : 0;
    var out = { rafCount: mx.rafCount, rafPerSec: mx.rafPerSec, elapsed: round(elapsed, 2), animEvents: mx.animEvents, transEvents: mx.transEvents, mqCalls: mx.mqCalls, reduceMatches: mx.reduceMatches };
    mx.rafWindowStart = now;
    mx.rafWindowCount = 0;
    return out;
  }

  function scrollInfo() {
    var de = document.documentElement;
    var body = document.body;
    return {
      scrollHeight: Math.max(de.scrollHeight, body ? body.scrollHeight : 0),
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      scrollY: window.scrollY,
      scrollBehaviorHtml: getComputedStyle(de).scrollBehavior,
      scrollBehaviorBody: body ? getComputedStyle(body).scrollBehavior : 'auto',
      overflowY: getComputedStyle(de).overflowY
    };
  }

  mx.snapshot = snapshot;
  mx.diff = diff;
  mx.animations = animationList;
  mx.scanStatic = scanStatic;
  mx.hoverCandidates = hoverCandidates;
  mx.clickCandidates = clickCandidates;
  mx.probeMedia = probeMedia;
  mx.pauseControl = pauseControl;
  mx.rafStats = rafStats;
  mx.scrollInfo = scrollInfo;
  mx._helpers = { cssPath: cssPath, accName: accName, rectOf: rectOf };
})();
`;
