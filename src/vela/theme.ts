/**
 * Deddy ST — Vela workspace theme.
 * Keep the chart workspace aligned with the application's default
 * Warm Obsidian & Champagne Amber design system.
 */

import { createTheme } from '@luxalgo/vela';

export const DEDDY_VELA_STORAGE_KEY = 'deddy-st-vela-workspace';

let cached: ReturnType<typeof createTheme> | null = null;

/** Default Vela chart theme, cached once and shared by the workspace. */
export function deddyVelaTheme() {
  if (!cached) {
    cached = createTheme({
      base: 'dark',
      colors: {
        background: '#0B0B0D',
        text: '#F2F0EB',
        grid: 'rgba(255, 255, 255, 0.08)',
        border: 'rgba(255, 255, 255, 0.10)',
        up: '#22C58B',
        down: '#E5484D',
        accent: '#EAB354',
      },
    });
  }
  return cached;
}
