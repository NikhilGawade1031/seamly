import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const targetDir = path.join(rootDir, 'public', 'mediapipe', 'wasm');

if (!existsSync(sourceDir)) {
  process.exit(0);
}

try {
  if (!statSync(sourceDir).isDirectory()) {
    process.exit(0);
  }

  mkdirSync(targetDir, { recursive: true });

  const sourceEntries = readdirSync(sourceDir, { withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  );
  const expectedFiles = new Set(sourceEntries.map((entry) => entry.name));

  // Remove stale artifacts from previous MediaPipe versions
  for (const existing of readdirSync(targetDir, { withFileTypes: true })) {
    if (!expectedFiles.has(existing.name)) {
      rmSync(path.join(targetDir, existing.name), { recursive: true, force: true });
    }
  }

  for (const entry of sourceEntries) {
    const srcPath = path.join(sourceDir, entry.name);
    const dstPath = path.join(targetDir, entry.name);
    const srcStat = statSync(srcPath);

    let needsCopy = true;
    if (existsSync(dstPath)) {
      const dstStat = statSync(dstPath);
      if (
        dstStat.isFile() &&
        dstStat.size === srcStat.size &&
        Math.trunc(dstStat.mtimeMs) === Math.trunc(srcStat.mtimeMs)
      ) {
        needsCopy = false;
      }
    }

    if (needsCopy) {
      copyFileSync(srcPath, dstPath);
      utimesSync(dstPath, srcStat.atime, srcStat.mtime);
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[sync-mediapipe-wasm] Failed to sync WASM assets: ${message}\n`);
  process.exit(1);
}
