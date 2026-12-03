import type {
  ComparisonMode,
  DiffChannelFilter,
  DiffDisplayMode,
  DiffMetric,
  DividerTheme,
  InspectionSettings,
  NamedPreset,
  SplitOrientation,
} from '../types';
import { clamp } from '../viewport/viewportMath';

const CUSTOM_PRESETS_STORAGE_KEY = 'seamly.customPresets.v1';

export const DEFAULT_INSPECTION_SETTINGS: InspectionSettings = {
  mode: 'side-by-side',
  dividerTheme: 'white',
  splitOrientation: 'vertical',
  diffMode: 'heatmap',
  diffChannel: 'all',
  diffMetric: 'rgba',
  ignoreAntiAliasing: false,
  thresholdPercent: 4,
  amplificationPercent: 200,
  diffOpacityPercent: 85,
  degreeThreshold: 15,
  passThresholdPercent: 1.0,
};

export const BUILT_IN_PRESETS: readonly NamedPreset[] = [
  {
    id: 'builtin-ui-regression',
    name: 'UI Regression',
    builtIn: true,
    settings: {
      ...DEFAULT_INSPECTION_SETTINGS,
      mode: 'diff',
      diffMode: 'mask',
      diffMetric: 'yiq',
      ignoreAntiAliasing: true,
      thresholdPercent: 1,
      amplificationPercent: 250,
      diffOpacityPercent: 90,
      passThresholdPercent: 0.5,
    },
  },
  {
    id: 'builtin-retouching',
    name: 'Retouching',
    builtIn: true,
    settings: {
      ...DEFAULT_INSPECTION_SETTINGS,
      mode: 'fade',
      diffMode: 'heatmap',
      diffMetric: 'cielab',
      ignoreAntiAliasing: false,
      thresholdPercent: 3,
      amplificationPercent: 150,
      diffOpacityPercent: 80,
      passThresholdPercent: 5,
    },
  },
  {
    id: 'builtin-pose-check',
    name: 'Pose Check',
    builtIn: true,
    settings: {
      ...DEFAULT_INSPECTION_SETTINGS,
      mode: 'split',
      diffMode: 'heatmap',
      diffMetric: 'rgba',
      ignoreAntiAliasing: false,
      thresholdPercent: 4,
      amplificationPercent: 200,
      diffOpacityPercent: 85,
      degreeThreshold: 10,
      passThresholdPercent: 5,
    },
  },
];

const VALID_MODES = new Set<ComparisonMode>([
  'side-by-side',
  'split',
  'fade',
  'flicker',
  'diff',
  'invert',
]);
const VALID_DIVIDERS = new Set<DividerTheme>(['white', 'black']);
const VALID_AXES = new Set<SplitOrientation>(['vertical', 'horizontal']);
const VALID_DIFF_MODES = new Set<DiffDisplayMode>(['heatmap', 'mask', 'rgb']);
const VALID_CHANNELS = new Set<DiffChannelFilter>(['all', 'luma', 'r', 'g', 'b']);
const VALID_METRICS = new Set<DiffMetric>(['rgba', 'cielab', 'yiq']);

function sanitizeSettings(raw: Partial<InspectionSettings> | null | undefined): InspectionSettings {
  const s = raw ?? {};
  return {
    mode: s.mode && VALID_MODES.has(s.mode) ? s.mode : DEFAULT_INSPECTION_SETTINGS.mode,
    dividerTheme:
      s.dividerTheme && VALID_DIVIDERS.has(s.dividerTheme)
        ? s.dividerTheme
        : DEFAULT_INSPECTION_SETTINGS.dividerTheme,
    splitOrientation:
      s.splitOrientation && VALID_AXES.has(s.splitOrientation)
        ? s.splitOrientation
        : DEFAULT_INSPECTION_SETTINGS.splitOrientation,
    diffMode:
      s.diffMode && VALID_DIFF_MODES.has(s.diffMode)
        ? s.diffMode
        : DEFAULT_INSPECTION_SETTINGS.diffMode,
    diffChannel:
      s.diffChannel && VALID_CHANNELS.has(s.diffChannel)
        ? s.diffChannel
        : DEFAULT_INSPECTION_SETTINGS.diffChannel,
    diffMetric:
      s.diffMetric && VALID_METRICS.has(s.diffMetric)
        ? s.diffMetric
        : DEFAULT_INSPECTION_SETTINGS.diffMetric,
    ignoreAntiAliasing:
      typeof s.ignoreAntiAliasing === 'boolean'
        ? s.ignoreAntiAliasing
        : DEFAULT_INSPECTION_SETTINGS.ignoreAntiAliasing,
    thresholdPercent: Number.isFinite(s.thresholdPercent)
      ? clamp(s.thresholdPercent!, 0, 50)
      : DEFAULT_INSPECTION_SETTINGS.thresholdPercent,
    amplificationPercent: Number.isFinite(s.amplificationPercent)
      ? clamp(s.amplificationPercent!, 100, 600)
      : DEFAULT_INSPECTION_SETTINGS.amplificationPercent,
    diffOpacityPercent: Number.isFinite(s.diffOpacityPercent)
      ? clamp(s.diffOpacityPercent!, 10, 100)
      : DEFAULT_INSPECTION_SETTINGS.diffOpacityPercent,
    degreeThreshold: Number.isFinite(s.degreeThreshold)
      ? clamp(s.degreeThreshold!, 1, 90)
      : DEFAULT_INSPECTION_SETTINGS.degreeThreshold,
    passThresholdPercent: Number.isFinite(s.passThresholdPercent)
      ? clamp(s.passThresholdPercent!, 0, 100)
      : DEFAULT_INSPECTION_SETTINGS.passThresholdPercent,
  };
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadCustomPresets(
  storage: Pick<Storage, 'getItem'> | null = getDefaultStorage(),
): NamedPreset[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is { id: string; name: string; settings?: Partial<InspectionSettings> } =>
          Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'),
      )
      .map((item) => ({
        id: item.id,
        name: item.name.trim() || 'Untitled Preset',
        builtIn: false,
        settings: sanitizeSettings(item.settings),
      }));
  } catch {
    return [];
  }
}

export function saveCustomPreset(
  name: string,
  settings: InspectionSettings,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getDefaultStorage(),
): NamedPreset[] {
  const cleanName = name.trim() || 'Custom Preset';
  const existing = loadCustomPresets(storage);
  const id = `custom-${Date.now().toString(36)}`;
  const next: NamedPreset[] = [
    ...existing,
    {
      id,
      name: cleanName,
      builtIn: false,
      settings: sanitizeSettings(settings),
    },
  ];
  if (storage) {
    try {
      storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function deleteCustomPreset(
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getDefaultStorage(),
): NamedPreset[] {
  const next = loadCustomPresets(storage).filter((item) => item.id !== id);
  if (storage) {
    try {
      storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

/**
 * Serializes InspectionSettings into compact URL query parameters for sharing.
 */
export function serializeSettingsToQuery(settings: InspectionSettings): string {
  const s = sanitizeSettings(settings);
  const params = new URLSearchParams();
  params.set('mode', s.mode);
  params.set('div', s.dividerTheme);
  params.set('axis', s.splitOrientation);
  params.set('dmode', s.diffMode);
  params.set('ch', s.diffChannel);
  params.set('metric', s.diffMetric);
  params.set('aa', s.ignoreAntiAliasing ? '1' : '0');
  params.set('thresh', String(s.thresholdPercent));
  params.set('gain', String(s.amplificationPercent));
  params.set('alpha', String(s.diffOpacityPercent));
  params.set('deg', String(s.degreeThreshold));
  params.set('pass', String(s.passThresholdPercent));
  return params.toString();
}

/**
 * Parses and validates InspectionSettings from URL search params.
 */
export function parseSettingsFromQuery(search: string): Partial<InspectionSettings> {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const out: Partial<InspectionSettings> = {};

  const mode = params.get('mode') as ComparisonMode | null;
  if (mode && VALID_MODES.has(mode)) out.mode = mode;

  const div = params.get('div') as DividerTheme | null;
  if (div && VALID_DIVIDERS.has(div)) out.dividerTheme = div;

  const axis = params.get('axis') as SplitOrientation | null;
  if (axis && VALID_AXES.has(axis)) out.splitOrientation = axis;

  const dmode = params.get('dmode') as DiffDisplayMode | null;
  if (dmode && VALID_DIFF_MODES.has(dmode)) out.diffMode = dmode;

  const ch = params.get('ch') as DiffChannelFilter | null;
  if (ch && VALID_CHANNELS.has(ch)) out.diffChannel = ch;

  const metric = params.get('metric') as DiffMetric | null;
  if (metric && VALID_METRICS.has(metric)) out.diffMetric = metric;

  const aa = params.get('aa');
  if (aa === '1' || aa === 'true') out.ignoreAntiAliasing = true;
  else if (aa === '0' || aa === 'false') out.ignoreAntiAliasing = false;

  const parseClamped = (key: string, min: number, max: number): number | undefined => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === '') return undefined;
    const num = Number(raw);
    return Number.isFinite(num) ? clamp(num, min, max) : undefined;
  };

  const thresh = parseClamped('thresh', 0, 50);
  if (thresh !== undefined) out.thresholdPercent = thresh;

  const gain = parseClamped('gain', 100, 600);
  if (gain !== undefined) out.amplificationPercent = gain;

  const alpha = parseClamped('alpha', 10, 100);
  if (alpha !== undefined) out.diffOpacityPercent = alpha;

  const deg = parseClamped('deg', 1, 90);
  if (deg !== undefined) out.degreeThreshold = deg;

  const pass = parseClamped('pass', 0, 100);
  if (pass !== undefined) out.passThresholdPercent = pass;

  return out;
}
