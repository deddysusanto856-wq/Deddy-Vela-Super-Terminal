/**
 * Deddy ST — Liquid Glass Spectrum theme for the Vela chart workspace.
 * A bright pearl canvas with blue-violet accents and high-contrast market colors.
 */

import { createTheme } from '@luxalgo/vela';

export const DEDDY_VELA_STORAGE_KEY = 'deddy-st-vela-workspace';

let cached: ReturnType<typeof createTheme> | null = null;

/** Theme Vela terang (dibuat sekali, dipakai ulang). */
export function deddyVelaTheme() {
  if (!cached) {
    cached = createTheme({
      base: 'light',
      colors: {
        background: '#F6F9FF',
        text: '#20324E',
        grid: '#E2EAF6',
        border: '#CBD8EC',
        up: '#109B84',
        down: '#D8617E',
        accent: '#6988E2',
      },
    });
  }
  return cached;
}
