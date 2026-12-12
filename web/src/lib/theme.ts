// Tema dashboard: terang, gelap, atau ikuti sistem. Disimpan di localStorage (per browser).
// index.html memasang kelas .dark sebelum React jalan supaya tidak ada kilatan tema terang.
import { useSyncExternalStore } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'wa-cs-theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

export const resolveTheme = (p: ThemePref): 'light' | 'dark' => (p === 'system' ? (media().matches ? 'dark' : 'light') : p)

function apply() {
  const dark = resolveTheme(getThemePref()) === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0E0E13' : '#F6F6FA')
  listeners.forEach((l) => l())
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, p)
  } catch {
    /* mode privat: tema tetap berlaku sampai halaman ditutup */
  }
  apply()
}

// Ikuti perubahan tema sistem (mis. HP berganti ke mode gelap malam hari) dan tab lain.
if (typeof window !== 'undefined') {
  media().addEventListener('change', () => getThemePref() === 'system' && apply())
  window.addEventListener('storage', (e) => e.key === KEY && apply())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** { pref, theme }: pilihan admin dan tema yang benar-benar dipakai. */
export function useTheme() {
  const pref = useSyncExternalStore(subscribe, getThemePref)
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(getThemePref()))
  return { pref, theme, setPref: setThemePref }
}
