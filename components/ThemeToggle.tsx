'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type AppTheme = 'light' | 'dark';

export default function ThemeToggle() {
  const [theme, setTheme] = useState<AppTheme>('light');

  useEffect(() => {
    const current =
      document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current);
  }, []);

  function toggleTheme() {
    const next: AppTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      window.localStorage.setItem('tripsplit_theme', next);
    } catch {
      // Ignore storage failures
    }
    window.dispatchEvent(new CustomEvent('tripsplit-theme', { detail: next }));
  }

  return (
    <button
      type="button"
      className="btn btn-sm"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {theme === 'dark' ? (
        <>
          <Sun size={14} color="#fbbf24" />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon size={14} color="#4f46e5" />
          <span>Dark</span>
        </>
      )}
    </button>
  );
}
