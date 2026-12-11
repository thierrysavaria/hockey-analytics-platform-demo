// Light/dark theme toggle.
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
