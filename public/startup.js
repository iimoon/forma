/* global document, setTimeout, performance, localStorage */
// Independent of the application module: WebKit defers CSS animation clocks until it loads.
// These timers reveal feedback only; they never delay application startup.
// Match the existing optional theme preference before the application module owns it.
try {
  const theme = localStorage.getItem('forma:theme:v1');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* Preference storage can be unavailable. */ }
const startup = document.querySelector('.boot-startup > .loading-state');
if (startup) {
  setTimeout(() => { if (startup.isConnected) startup.dataset.visible = 'true'; }, Math.max(0, 180 - performance.now()));
  setTimeout(() => {
    if (!startup.isConnected) return;
    startup.dataset.long = 'true';
    startup.querySelector('[role="status"]').textContent = 'Still opening Forma. Reload to try again.';
  }, Math.max(0, 8000 - performance.now()));
}
