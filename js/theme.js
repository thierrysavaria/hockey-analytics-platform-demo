// Light/dark theme toggle.
//
// This file only wires the TOGGLE BUTTON. The early theme application (so a
// light-saved visitor doesn't see a flash of the default dark theme) lives as
// an inline <script> at the very top of each page's <head>, before the CSS
// link -- an external/deferred script here would still run after first paint
// on a slow connection.
(function () {
  function apply(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('demo-theme', theme); } catch (e) { /* storage unavailable, toggle still works for this page view */ }
  }
  function current() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }
  function sync(btn) {
    var t = current();
    btn.setAttribute('aria-pressed', t === 'light');
    btn.textContent = t === 'light' ? '☾ Dark' : '☀ Light';
    btn.title = t === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  }
  document.addEventListener('DOMContentLoaded', function () {
    var btns = document.querySelectorAll('[data-theme-toggle]');
    btns.forEach(function (btn) {
      sync(btn);
      btn.addEventListener('click', function () {
        apply(current() === 'light' ? 'dark' : 'light');
        sync(btn);
      });
    });
  });
})();
