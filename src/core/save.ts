/**
 * Save game. For now a temporary store in the browser (localStorage): one JSON blob per
 * browser, survives reloads, gone if the player clears site data. Everything goes through
 * loadSave / writeSave / clearSave, so swapping in a real database later (Cloudflare D1 behind
 * a Pages Function) only changes this file.
 */

const KEY = 'auto-anna-save';
/** The last save that loaded fine: used if the main one is corrupt (a write cut off mid-way). */
const BACKUP_KEY = 'auto-anna-save.bak';
export const VERSION = 1;

/**
 * Upgrades an older save one version at a time. When VERSION goes up, add a step here instead of
 * letting old saves drop: before this, any bump silently wiped every player's progress.
 * MIGRATIONS[n] turns a version-n save into version n + 1.
 */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {};

export interface SaveData {
  v: number;
  savedAt: number; // real time (ms)
  gameMs: number; // in-game clock (ms timestamp, IST shown)
  economy: { cash: number; loan: number; rides: number; earnedToday: number; paidToday: number; missedDays: number; day: number | null; seized?: boolean; savings?: number };
  /** Uncle's auto: petrol (litres) and condition (older saves: full / new). */
  upkeep?: { fuel: number; condition: number };
  energy: number;
  /** Game hours since you last slept (older saves: rested). */
  awake?: number;
  health: number;
  player: { x: number; y: number; z: number; yaw: number };
  auto: { x: number; y: number; z: number; heading: number };
  /** Homes you own (indices into world/homes.ts HOMES); older saves: just the rented one. */
  homes?: number[];
  /** Story progress (older saves: chapter 1, or 2 if the kadan was already paid). */
  story?: { chapter: number; done?: string[] };
  /** Rent on the Mandaveli house (Chapter 2). */
  rent?: { active: boolean; dueDay: number; owed: number; evicted: boolean };
  /** Chapter 2: auto upgrades + paint, and vehicles bought from the dealer (where you left them). */
  /** Shopping bag + what's in it (player/bag.ts). */
  bag?: { owned: boolean; items: { name: string; price: number; energy: number; seconds: number; color: string }[] };
  /** Anna Travels (Chapter 3). */
  fleet?: { autos: { driver: string | null; kind?: 'auto' | 'cab' | 'van' }[]; earned: number; seen: number | null; contract?: boolean; peace?: boolean; warehouse?: boolean; busContract?: boolean };
  garage?: { upgrades: string[]; paint: number; vehicles: { stock: string; kind: string; colour?: number; x: number; z: number; heading: number; fuel?: number; condition?: number }[] };
}

/** Parse + migrate one stored save; null if it is unreadable or from a future version. Pure (checked). */
export function parseSave(raw: string | null): SaveData | null {
  if (!raw) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || typeof data.v !== 'number') return null;
  while ((data.v as number) < VERSION) {
    const step = MIGRATIONS[data.v as number];
    if (!step) return null; // no path from this version: start fresh
    data = { ...step(data), v: (data.v as number) + 1 };
  }
  return data.v === VERSION ? (data as unknown as SaveData) : null;
}

export function loadSave(): SaveData | null {
  try {
    const main = localStorage.getItem(KEY);
    const data = parseSave(main);
    if (data) {
      if (main) localStorage.setItem(BACKUP_KEY, main); // known good: keep a copy
      return data;
    }
    const backup = parseSave(localStorage.getItem(BACKUP_KEY));
    if (backup && main) console.warn('[save] main save unreadable, loaded the backup');
    return backup;
  } catch {
    return null; // storage blocked (private mode): start fresh
  }
}

export function writeSave(data: Omit<SaveData, 'v' | 'savedAt'>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, savedAt: Date.now(), ...data }));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(BACKUP_KEY);
  } catch {
    // nothing to clear
  }
}
