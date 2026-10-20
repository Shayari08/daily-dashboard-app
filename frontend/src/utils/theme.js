// Light/dark theme: stored per browser, defaults to the OS preference
const STORAGE_KEY = 'dashboard-theme';

export const getInitialTheme = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch (e) {
    // storage unavailable — fall through to OS preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

export const getCurrentTheme = () =>
  document.documentElement.getAttribute('data-theme') || 'light';

export const applyTheme = (theme, persist = false) => {
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (e) {
      // ignore — theme still applies for this session
    }
  }
};
