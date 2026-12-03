import { isSupportedImageFile } from '../canvas/imageLoader';

export interface RawBatchPair {
  id: string;
  label: string;
  leftFile: File;
  rightFile: File;
}

type Role = 'left' | 'right' | null;

function classifyFileRoleAndStem(file: File): { role: Role; stem: string } {
  const rawPath =
    (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  const normalized = rawPath.replace(/\\/g, '/').toLowerCase();
  const segments = normalized.split('/').filter(Boolean);
  const fileName = segments[segments.length - 1] ?? normalized;
  const baseNoExt = fileName.replace(/\.[^.]+$/, '');

  let role: Role = null;
  // Check folder role markers (e.g. before/frame1.png vs after/frame1.png)
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (seg === 'before' || seg === 'left' || seg === 'a' || seg === 'old' || seg === 'baseline') {
      role = 'left';
      break;
    }
    if (seg === 'after' || seg === 'right' || seg === 'b' || seg === 'new' || seg === 'actual') {
      role = 'right';
      break;
    }
  }

  let stem = baseNoExt;
  const leftPatterns = [
    /(?:^|[_\-. ])(before|left|old|baseline|a)$/i,
    /^(before|left|old|baseline)[_\-. ]/i,
  ];
  const rightPatterns = [
    /(?:^|[_\-. ])(after|right|new|actual|b)$/i,
    /^(after|right|new|actual)[_\-. ]/i,
  ];

  for (const re of leftPatterns) {
    if (re.test(stem)) {
      role = role ?? 'left';
      stem = stem.replace(re, '').replace(/^[_\-. ]+|[_\-. ]+$/g, '');
      break;
    }
  }
  if (role !== 'left') {
    for (const re of rightPatterns) {
      if (re.test(stem)) {
        role = role ?? 'right';
        stem = stem.replace(re, '').replace(/^[_\-. ]+|[_\-. ]+$/g, '');
        break;
      }
    }
  }

  if (!stem) {
    stem = baseNoExt;
  }

  return { role, stem };
}

/**
 * Pairs dropped/selected image files into Before/After batch pairs using semantic
 * naming/folder conventions first, then natural numeric filename order as fallback.
 */
export function pairBatchImageFiles(files: readonly File[]): RawBatchPair[] {
  const supported = files.filter((f) => isSupportedImageFile(f));
  if (supported.length < 2) return [];

  const sorted = [...supported].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );

  const buckets = new Map<string, { left?: File; right?: File }>();
  const unmatched: File[] = [];

  for (const file of sorted) {
    const { role, stem } = classifyFileRoleAndStem(file);
    if (!role) {
      unmatched.push(file);
      continue;
    }
    const entry = buckets.get(stem) ?? {};
    if (role === 'left' && !entry.left) {
      entry.left = file;
      buckets.set(stem, entry);
    } else if (role === 'right' && !entry.right) {
      entry.right = file;
      buckets.set(stem, entry);
    } else {
      unmatched.push(file);
    }
  }

  const pairs: RawBatchPair[] = [];
  let idx = 1;

  for (const [stem, entry] of buckets.entries()) {
    if (entry.left && entry.right) {
      pairs.push({
        id: `batch-${idx}-${stem}`,
        label: stem,
        leftFile: entry.left,
        rightFile: entry.right,
      });
      idx += 1;
    } else {
      if (entry.left) unmatched.push(entry.left);
      if (entry.right) unmatched.push(entry.right);
    }
  }

  unmatched.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );

  for (let i = 0; i + 1 < unmatched.length; i += 2) {
    const leftFile = unmatched[i];
    const rightFile = unmatched[i + 1];
    const label = leftFile.name.replace(/\.[^.]+$/, '');
    pairs.push({
      id: `batch-${idx}-${label}`,
      label,
      leftFile,
      rightFile,
    });
    idx += 1;
  }

  return pairs;
}

/**
 * Evaluates whether a pair passes a maximum allowed changed-pixel percentage budget.
 */
export function evaluateBatchPassFail(
  changedPercent: number,
  passThresholdPercent: number,
): boolean {
  if (!Number.isFinite(changedPercent) || !Number.isFinite(passThresholdPercent)) {
    return false;
  }
  const budget = Math.max(0, passThresholdPercent);
  return changedPercent <= budget;
}

/**
 * Steps cleanly through a batch queue with wrap-around.
 */
export function stepBatchIndex(
  currentIndex: number,
  count: number,
  direction: -1 | 1,
): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const safeCount = Math.floor(count);
  const curr = Number.isFinite(currentIndex) ? Math.floor(currentIndex) : 0;
  return ((curr + direction) % safeCount + safeCount) % safeCount;
}
