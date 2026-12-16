export interface StageBgDebugParams {
  /** Multiplier on each scene's exponential fog density (default 1.0). */
  fogDensityMul: number;
  /** Overall atmospheric mist luminance multiplier (default 1.0). */
  fogBrightness: number;
  /** Upper-center atmospheric sky haze intensity (default 1.0, Banana ref style). */
  skyHazeBoost: number;
  /** Obsidian body base reflectance — low = near-black silhouette (default 0.16). */
  obsidianAlbedo: number;
  /** Subtle architectural facet separation without pastel toy fill (default 0.24). */
  facetContrast: number;
  /** Tight hairline edge rim highlight on silhouette bevels (default 0.36). */
  edgeRim: number;
  /** Rim tightness exponent — higher = razor-thin edge catch (default 3.8). */
  rimPower: number;
  /** Multiplier on subtle accent strips/rain/sparks opacity (default 1.0). */
  accentOpacity: number;
}

export const DEFAULT_STAGE_BG_DEBUG: Readonly<StageBgDebugParams> = {
  fogDensityMul: 0.75,
  fogBrightness: 0.6,
  skyHazeBoost: 1,
  obsidianAlbedo: 0.1,
  facetContrast: 0.1,
  edgeRim: 1,
  rimPower: 2.5,
  accentOpacity: 0.5,
};

type Listener = () => void;

class StageBgDebugStore {
  /** Direct mutable reference read inside the Three.js render loop (zero GC). */
  readonly params: StageBgDebugParams = { ...DEFAULT_STAGE_BG_DEBUG };
  private _active = false;
  version = 0;
  private _snapshot: { active: boolean; params: StageBgDebugParams } = {
    active: false,
    params: { ...DEFAULT_STAGE_BG_DEBUG },
  };
  private _listeners = new Set<Listener>();

  subscribe = (fn: Listener): (() => void) => {
    this._listeners.add(fn);
    return () => {
      this._listeners.delete(fn);
    };
  };

  getSnapshot = (): { active: boolean; params: StageBgDebugParams } => {
    return this._snapshot;
  };

  setActive(active: boolean): void {
    if (this._active === active) return;
    this._active = active;
    this._emit();
  }

  setParam<K extends keyof StageBgDebugParams>(key: K, value: StageBgDebugParams[K]): void {
    if (this.params[key] === value) return;
    this.params[key] = value;
    this._emit();
  }

  reset(): void {
    Object.assign(this.params, DEFAULT_STAGE_BG_DEBUG);
    this._emit();
  }

  private _emit(): void {
    this.version++;
    this._snapshot = { active: this._active, params: { ...this.params } };
    for (const fn of this._listeners) fn();
  }
}

export const stageBgDebugStore = new StageBgDebugStore();
