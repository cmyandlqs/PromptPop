export interface HistoryItem {
  id: string;
  content: string;
  createdAt: number;
}

export interface AppSettings {
  hotkey: string;
  showOnLaunch: boolean;
}

export const DEFAULT_HOTKEY = "Ctrl + Shift + Space";
export const HISTORY_UPDATED_EVENT = "promptpop://history-updated";
export const PREFILL_CAPTURE_EVENT = "promptpop://prefill-capture";
export const HOTKEY_STATE_EVENT = "promptpop://hotkey-state-changed";

const HISTORY_KEY = "promptpop_history";
const SETTINGS_KEY = "promptpop_settings";
const LEGACY_HISTORY_KEY = "prompthop_history";
const LEGACY_SETTINGS_KEY = "prompthop_settings";

function readJson<T>(key: string): T | null {
  const raw = localStorage.getItem(key);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    console.error(`Failed to parse localStorage key "${key}":`, error);
    return null;
  }
}

export function readHistory(): HistoryItem[] {
  const history = readJson<HistoryItem[]>(HISTORY_KEY) ?? readJson<HistoryItem[]>(LEGACY_HISTORY_KEY) ?? [];
  return Array.isArray(history) ? history : [];
}

export function writeHistory(history: HistoryItem[]): void {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  localStorage.removeItem(LEGACY_HISTORY_KEY);
}

export function clearHistory(): void {
  localStorage.removeItem(HISTORY_KEY);
  localStorage.removeItem(LEGACY_HISTORY_KEY);
}

export function saveHistoryItem(content: string): HistoryItem[] {
  const existing = readHistory();
  const newItem: HistoryItem = {
    id: Date.now().toString(),
    content,
    createdAt: Date.now(),
  };

  const deduped = existing.filter((item) => item.content !== content);
  const nextHistory = [newItem, ...deduped].slice(0, 20);

  writeHistory(nextHistory);
  return nextHistory;
}

export function readSettings(): AppSettings {
  const settings =
    readJson<Partial<AppSettings>>(SETTINGS_KEY) ??
    readJson<Partial<AppSettings>>(LEGACY_SETTINGS_KEY) ??
    {};

  return {
    hotkey: settings.hotkey || DEFAULT_HOTKEY,
    showOnLaunch: settings.showOnLaunch !== false,
  };
}

export function writeSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  localStorage.removeItem(LEGACY_SETTINGS_KEY);
}

export function normalizeHotkeyForRegistration(hotkey: string): string {
  return hotkey
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("+");
}
