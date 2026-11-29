// Projektspeicher auf einem Schlüssel-Wert-Speicher (im Browser: localStorage; Tests: Speicher im Arbeitsspeicher).
import { type Project, parseProject, serializeProject } from "./format.ts";

export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

export interface ProjectMeta {
  id: string;
  name: string;
  modified: string;
}

const PREFIX = "mathe-app:project:";
const LAST = "mathe-app:last";

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  /** Test-Hilfe: nach so vielen Schreibvorgängen „Speicher voll“ simulieren */
  failAfter: number | null = null;
  getItem(k: string): string | null {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.failAfter !== null) {
      if (this.failAfter <= 0) throw new Error("QuotaExceededError");
      this.failAfter--;
    }
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  keys(): string[] {
    return [...this.m.keys()];
  }
}

/** localStorage als KV; null, wenn der Zugriff gesperrt ist. */
export function browserKV(): KV | null {
  try {
    const ls = window.localStorage;
    const probe = "mathe-app:probe";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return {
      getItem: (k) => ls.getItem(k),
      setItem: (k, v) => ls.setItem(k, v),
      removeItem: (k) => ls.removeItem(k),
      keys: () => Object.keys(ls),
    };
  } catch {
    return null;
  }
}

export type SaveResult = { ok: true } | { ok: false; error: string };

export class ProjectStore {
  private kv: KV;
  constructor(kv: KV) {
    this.kv = kv;
  }

  /** Alle gespeicherten Projekte, zuletzt geändertes zuerst; beschädigte Einträge werden übersprungen. */
  list(): ProjectMeta[] {
    const out: ProjectMeta[] = [];
    for (const k of this.kv.keys()) {
      if (!k.startsWith(PREFIX)) continue;
      const p = this.load(k.slice(PREFIX.length));
      if (p) out.push({ id: p.id, name: p.name, modified: p.modified });
    }
    return out.sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : a.name.localeCompare(b.name)));
  }

  load(id: string): Project | null {
    const text = this.kv.getItem(PREFIX + id);
    if (text === null) return null;
    const r = parseProject(text);
    // der Schlüssel ist maßgeblich für die Kennung
    return r.ok ? { ...r.project, id } : null;
  }

  save(p: Project): SaveResult {
    try {
      this.kv.setItem(PREFIX + p.id, serializeProject(p));
      return { ok: true };
    } catch (e) {
      const quota = e instanceof Error && /quota/i.test(`${e.name} ${e.message}`);
      return { ok: false, error: quota ? "Der Browser-Speicher ist voll." : "Speichern nicht möglich." };
    }
  }

  remove(id: string): void {
    this.kv.removeItem(PREFIX + id);
    if (this.lastId() === id) this.kv.removeItem(LAST);
  }

  lastId(): string | null {
    return this.kv.getItem(LAST);
  }

  setLast(id: string): void {
    try {
      this.kv.setItem(LAST, id);
    } catch {
      /* nicht kritisch */
    }
  }
}
