(() => {
  const storageKey = 'talatinda_architecture_theme';
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const saved = localStorage.getItem(storageKey);
  const theme = saved === 'light' || saved === 'dark'
    ? saved
    : (media.matches ? 'dark' : 'light');

  function applyTheme(nextTheme) {
    root.dataset.theme = nextTheme;
    root.style.colorScheme = nextTheme;

    const toggle = document.getElementById('theme-toggle');
    if (!toggle) return;

    const isDark = nextTheme === 'dark';
    toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    toggle.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    toggle.querySelector('.theme-icon').textContent = isDark ? '☀' : '☾';
    toggle.querySelector('.theme-label').textContent = isDark ? 'Light mode' : 'Dark mode';

    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', isDark ? '#0e1621' : '#fff');
  }

  applyTheme(theme);

  const toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const nextTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(storageKey, nextTheme);
      applyTheme(nextTheme);
    });
  }

  media.addEventListener('change', (event) => {
    if (localStorage.getItem(storageKey)) return;
    applyTheme(event.matches ? 'dark' : 'light');
  });
})();
