import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_PRESETS,
  DEFAULT_INSPECTION_SETTINGS,
  deleteCustomPreset,
  loadCustomPresets,
  parseSettingsFromQuery,
  saveCustomPreset,
  serializeSettingsToQuery,
} from './presetStore';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('presetStore', () => {
  it('provides built-in UI Regression, Retouching, and Pose Check presets', () => {
    const names = BUILT_IN_PRESETS.map((p) => p.name);
    expect(names).toEqual(['UI Regression', 'Retouching', 'Pose Check']);
    expect(BUILT_IN_PRESETS.every((p) => p.builtIn)).toBe(true);
  });

  it('saves, loads, and deletes custom presets in storage and recovers from corrupt JSON', () => {
    const corrupt = createMemoryStorage({ 'seamly.customPresets.v1': '{not-json' });
    expect(loadCustomPresets(corrupt)).toEqual([]);

    const storage = createMemoryStorage();
    const saved = saveCustomPreset(
      'My QA Profile',
      { ...DEFAULT_INSPECTION_SETTINGS, thresholdPercent: 2, diffMetric: 'cielab' },
      storage,
    );
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('My QA Profile');
    expect(saved[0].builtIn).toBe(false);
    expect(loadCustomPresets(storage)).toHaveLength(1);

    const afterDelete = deleteCustomPreset(saved[0].id, storage);
    expect(afterDelete).toEqual([]);
    expect(loadCustomPresets(storage)).toEqual([]);
  });

  it('round-trips settings via URL query params and safely rejects invalid/out-of-range values', () => {
    const custom = {
      ...DEFAULT_INSPECTION_SETTINGS,
      mode: 'diff' as const,
      dividerTheme: 'black' as const,
      splitOrientation: 'horizontal' as const,
      diffMode: 'mask' as const,
      diffChannel: 'luma' as const,
      diffMetric: 'yiq' as const,
      ignoreAntiAliasing: true,
      thresholdPercent: 2,
      amplificationPercent: 350,
      diffOpacityPercent: 75,
      degreeThreshold: 10,
      passThresholdPercent: 1.5,
    };

    const query = serializeSettingsToQuery(custom);
    const parsed = parseSettingsFromQuery(`?${query}`);
    expect(parsed).toEqual(custom);

    const sanitized = parseSettingsFromQuery(
      '?mode=bogus&metric=invalid&thresh=9999&gain=-50&aa=1&div=black&pass=NaN',
    );
    expect(sanitized.mode).toBeUndefined();
    expect(sanitized.diffMetric).toBeUndefined();
    expect(sanitized.thresholdPercent).toBe(50);
    expect(sanitized.amplificationPercent).toBe(100);
    expect(sanitized.ignoreAntiAliasing).toBe(true);
    expect(sanitized.dividerTheme).toBe('black');
    expect(sanitized.passThresholdPercent).toBeUndefined();
  });
});
