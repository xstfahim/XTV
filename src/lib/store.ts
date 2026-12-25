import { load, type Store } from "@tauri-apps/plugin-store";
import { DEFAULT_SETTINGS, type AppSettings } from "../types";

const STORE_FILE = "settings.json";
const LOCAL_FALLBACK_KEY = "xtv.settings.v1";

let storePromise: Promise<Store | null> | null = null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getStore(): Promise<Store | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  if (!storePromise) {
    storePromise = load(STORE_FILE, { autoSave: 150 }).catch(() => null);
  }
  return storePromise;
}

function sanitizeSettings(raw: Partial<AppSettings>): AppSettings {
  const volume =
    typeof raw.volume === "number" && Number.isFinite(raw.volume)
      ? Math.min(1, Math.max(0, raw.volume))
      : DEFAULT_SETTINGS.volume;

  const scheme = raw.serverScheme === "https" ? "https" : "http";
  const host =
    typeof raw.serverHost === "string" && raw.serverHost.trim().length > 0
      ? raw.serverHost.trim()
      : DEFAULT_SETTINGS.serverHost;

  const port = typeof raw.serverPort === "string" ? raw.serverPort.trim() : "";
  const playlistPath = typeof raw.playlistPath === "string" ? raw.playlistPath.trim() : "";

  return {
    serverScheme: scheme,
    serverHost: host,
    serverPort: port,
    playlistPath,
    lastChannelId: typeof raw.lastChannelId === "string" ? raw.lastChannelId : null,
    lastChannelUrl: typeof raw.lastChannelUrl === "string" ? raw.lastChannelUrl : null,
    volume,
    muted: typeof raw.muted === "boolean" ? raw.muted : false,
  };
}

export async function loadSettings(): Promise<AppSettings> {
  const store = await getStore();
  if (store) {
    try {
      const entries: Partial<AppSettings> = {};
      const keys = Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[];
      for (const key of keys) {
        const value = await store.get<unknown>(key);
        if (value !== undefined) {
          (entries as Record<string, unknown>)[key] = value;
        }
      }
      return sanitizeSettings(entries);
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  try {
    const raw = window.localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettingsPatch(patch: Partial<AppSettings>): Promise<void> {
  const store = await getStore();
  if (store) {
    try {
      for (const [key, value] of Object.entries(patch)) {
        await store.set(key, value);
      }
      await store.save();
    } catch {
      // Ignore transient disk errors so playback stays uninterrupted.
    }
    return;
  }

  try {
    const existingRaw = window.localStorage.getItem(LOCAL_FALLBACK_KEY);
    const existing = existingRaw ? (JSON.parse(existingRaw) as Partial<AppSettings>) : {};
    window.localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify({ ...existing, ...patch }));
  } catch {
    // Ignore storage quota errors in browser preview.
  }
}
