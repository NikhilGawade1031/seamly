import { describe, expect, it } from 'vitest';
import {
  evaluateBatchPassFail,
  pairBatchImageFiles,
  stepBatchIndex,
} from './batchQueue';

function makeFile(name: string, relativePath?: string): File {
  const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
  if (relativePath) {
    Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
  }
  return file;
}

describe('batchQueue', () => {
  it('pairs before/after files by semantic naming and folder conventions while ignoring non-images', () => {
    const files = [
      makeFile('notes.txt'),
      makeFile('hero_after.png'),
      makeFile('hero_before.png'),
      makeFile('card-a.png'),
      makeFile('card-b.png'),
      makeFile('frame1.png', 'batch/after/frame1.png'),
      makeFile('frame1.png', 'batch/before/frame1.png'),
    ];

    const pairs = pairBatchImageFiles(files);
    expect(pairs).toHaveLength(3);

    const hero = pairs.find((p) => p.label.toLowerCase().includes('hero'));
    expect(hero?.leftFile.name).toBe('hero_before.png');
    expect(hero?.rightFile.name).toBe('hero_after.png');

    const card = pairs.find((p) => p.label.toLowerCase().includes('card'));
    expect(card?.leftFile.name).toBe('card-a.png');
    expect(card?.rightFile.name).toBe('card-b.png');

    const folderPair = pairs.find((p) => p.label.toLowerCase().includes('frame1'));
    expect((folderPair?.leftFile as File & { webkitRelativePath?: string }).webkitRelativePath).toContain(
      'before',
    );
    expect((folderPair?.rightFile as File & { webkitRelativePath?: string }).webkitRelativePath).toContain(
      'after',
    );
  });

  it('falls back to natural numeric ordering for unpaired filenames and ignores trailing odd file', () => {
    const files = [makeFile('shot10.png'), makeFile('shot2.png'), makeFile('shot1.png')];
    const pairs = pairBatchImageFiles(files);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].leftFile.name).toBe('shot1.png');
    expect(pairs[0].rightFile.name).toBe('shot2.png');
  });

  it('evaluates pass/fail diff threshold budgets and wraps batch queue indices safely', () => {
    expect(evaluateBatchPassFail(0.4, 0.5)).toBe(true);
    expect(evaluateBatchPassFail(0.5, 0.5)).toBe(true);
    expect(evaluateBatchPassFail(1.2, 0.5)).toBe(false);
    expect(evaluateBatchPassFail(Number.NaN, 1)).toBe(false);

    expect(stepBatchIndex(0, 3, 1)).toBe(1);
    expect(stepBatchIndex(2, 3, 1)).toBe(0);
    expect(stepBatchIndex(0, 3, -1)).toBe(2);
    expect(stepBatchIndex(0, 0, 1)).toBe(0);
  });
});
