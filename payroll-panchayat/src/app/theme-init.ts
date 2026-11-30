// Applies the saved light/dark preference before React renders (no flash).
// Only the theme choice is stored in the browser - never payroll data.
try {
  const saved = localStorage.getItem('pp-theme');
  const dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', dark);
} catch {
  /* storage unavailable: follow the system */
}
export {};
