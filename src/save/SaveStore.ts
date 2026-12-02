import { decodeReplay, encodeReplay, type ReplayData } from '../replay/Replay';
import { OUTFITS, type BodyKind, type Outfit } from '../player/SkierRig';
import { PARKS, type ParkDef } from '../world/parks';

export type Settings = {
  quality: 'low' | 'high';
  master: number;
  sfx: number;
  music: number;
  /** Character look: body type, last preset picked ('custom' after edits) and the colours. */
  look: { body: BodyKind; preset: string; outfit: Outfit };
  hints: boolean;
  units: 'kmh' | 'mph';
  /** In-run camera: third-person chase or first-person visor. */
  view: 'chase' | 'pov';
};

export type ParkRecord = { best: number; medal: 0 | 1 | 2 | 3; bestTrick: string; runs: number };

export type SaveData = {
  version: 1;
  settings: Settings;
  parks: Record<string, ParkRecord>;
  totalRuns: number;
};

const KEY = 'corkneven.save.v1';
const REPLAY_KEY = (id: string) => `corkneven.replay.v1.${id}`;

export const defaultSave = (): SaveData => ({
  version: 1,
  settings: { quality: 'high', master: 0.8, sfx: 0.9, music: 0.35, look: { body: 'rider', preset: 'freeride', outfit: { ...OUTFITS.freeride } }, hints: true, units: 'kmh', view: 'chase' },
  parks: {},
  totalRuns: 0,
});

function mergeLook(base: Settings['look'], saved: Partial<Settings['look']> | undefined): Settings['look'] {
  if (!saved || typeof saved !== 'object') return base;
  return {
    body: saved.body === 'snowman' ? 'snowman' : 'rider',
    preset: typeof saved.preset === 'string' ? saved.preset : base.preset,
    outfit: { ...base.outfit, ...(saved.outfit ?? {}) },
  };
}

/** Versioned localStorage persistence; tolerant of corrupt or missing data. */
export class SaveStore {
  data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    const base = defaultSave();
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      if (parsed.version !== 1) return base;
      return {
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings ?? {}), look: mergeLook(base.settings.look, parsed.settings?.look) },
        parks: { ...(parsed.parks ?? {}) },
      };
    } catch {
      return base;
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or disabled: keep playing */
    }
  }

  record(id: string): ParkRecord {
    return this.data.parks[id] ?? { best: 0, medal: 0, bestTrick: '', runs: 0 };
  }

  isUnlocked(park: ParkDef): boolean {
    if (!park.unlock) return true;
    return this.record(park.unlock.park).medal >= park.unlock.medal;
  }

  /** Returns the new medal level and whether it is a personal best. */
  submitRun(park: ParkDef, score: number, bestTrick: string): { medal: 0 | 1 | 2 | 3; pb: boolean; newMedal: boolean; unlocked: string[] } {
    const rec = this.record(park.id);
    const before = PARKS.filter((p) => this.isUnlocked(p)).map((p) => p.id);
    let medal: 0 | 1 | 2 | 3 = 0;
    park.medals.forEach((m, i) => {
      if (score >= m) medal = (i + 1) as 1 | 2 | 3;
    });
    const pb = score > rec.best;
    const newMedal = medal > rec.medal;
    this.data.parks[park.id] = {
      best: Math.max(rec.best, score),
      medal: Math.max(rec.medal, medal) as 0 | 1 | 2 | 3,
      bestTrick: pb ? bestTrick : rec.bestTrick,
      runs: rec.runs + 1,
    };
    this.data.totalRuns += 1;
    this.save();
    const after = PARKS.filter((p) => this.isUnlocked(p)).map((p) => p.id);
    return { medal, pb, newMedal, unlocked: after.filter((id) => !before.includes(id)) };
  }

  saveReplay(data: ReplayData): boolean {
    try {
      localStorage.setItem(REPLAY_KEY(data.parkId), encodeReplay(data));
      return true;
    } catch {
      return false;
    }
  }

  loadReplay(id: string): ReplayData | null {
    const raw = localStorage.getItem(REPLAY_KEY(id));
    return raw ? decodeReplay(raw) : null;
  }

  reset(): void {
    this.data = defaultSave();
    for (const p of PARKS) localStorage.removeItem(REPLAY_KEY(p.id));
    this.save();
  }
}
