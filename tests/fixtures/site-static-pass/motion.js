// Aurora Studio demo fixture — JS-driven motion that a static CSS checker cannot see.
// Every motion here ignores prefers-reduced-motion: reduce on purpose (the "before" page).
(function () {
  'use strict';

  // 1. Smooth scrolling switched on from script — invisible to a linked-CSS scanner.
  document.documentElement.style.scrollBehavior = 'smooth';

  // 2. Infinite rotating badge driven by requestAnimationFrame.
  var badge = document.getElementById('orbit-badge');
  var start = null;
  function spin(t) {
    if (start === null) start = t;
    var deg = ((t - start) / 1000) * 60;
    badge.style.transform = 'rotate(' + deg.toFixed(2) + 'deg)';
    window.requestAnimationFrame(spin);
  }
  window.requestAnimationFrame(spin);

  // 3. Hero art parallax: translateY follows the scroll position.
  var art = document.getElementById('hero-art');
  function onScroll() {
    var y = window.scrollY || window.pageYOffset || 0;
    art.style.transform = 'translate3d(0,' + (y * 0.35).toFixed(1) + 'px,0)';
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // 4. Scroll reveal with the Web Animations API (element.animate).
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && !entry.target.dataset.shown) {
          entry.target.dataset.shown = '1';
          entry.target.animate(
            [{ opacity: 0, transform: 'translateY(42px)' }, { opacity: 1, transform: 'translateY(0)' }],
            { duration: 750, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' }
          );
        }
      });
    }, { threshold: 0.25 });
    reveals.forEach(function (el) { io.observe(el); });
  }

  // 5. Hover zoom on cards — Web Animations API, no CSS transition involved.
  document.querySelectorAll('.card').forEach(function (card) {
    card.addEventListener('mouseenter', function () {
      card.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }], { duration: 360, easing: 'ease-out', fill: 'forwards' });
    });
    card.addEventListener('mouseleave', function () {
      card.animate([{ transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
    });
  });

  // 6. FAQ accordion — WAAPI slide on click.
  var toggle = document.getElementById('faq-toggle');
  var panel = document.getElementById('faq-panel');
  toggle.addEventListener('click', function () {
    var open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    panel.hidden = false;
    panel.animate(
      [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 280, fill: 'both' }
    );
    if (open) window.setTimeout(function () { panel.hidden = true; }, 280);
  });
})();
