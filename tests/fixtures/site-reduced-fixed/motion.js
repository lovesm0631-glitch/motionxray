// Aurora Studio demo fixture — the "after" page: every motion is disabled under
// prefers-reduced-motion: reduce (OS setting) or when the user turns motion off.
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) {
    // No smooth scrolling, no rAF loop, no parallax, no WAAPI reveal/hover, no accordion slide.
    return;
  }
  document.documentElement.style.scrollBehavior = 'smooth';
  var badge = document.getElementById('orbit-badge');
  var start = null;
  function spin(t) {
    if (start === null) start = t;
    badge.style.transform = 'rotate(' + (((t - start) / 1000) * 60).toFixed(2) + 'deg)';
    window.requestAnimationFrame(spin);
  }
  window.requestAnimationFrame(spin);
  var art = document.getElementById('hero-art');
  window.addEventListener('scroll', function () {
    art.style.transform = 'translate3d(0,' + ((window.scrollY || 0) * 0.35).toFixed(1) + 'px,0)';
  }, { passive: true });
  document.querySelectorAll('.reveal').forEach(function (el) { el.style.opacity = '1'; });
})();
