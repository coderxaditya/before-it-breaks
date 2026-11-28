import { unzipSync } from 'fflate';

/** Text files we scan, keyed by path relative to the repo root. */
export type RepoFiles = Map<string, string>;

export class ZipError extends Error {}

export interface ZipLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

export const DEFAULT_LIMITS: ZipLimits = {
  maxFiles: 5000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
};

const SKIP_DIRS =
  /(^|\/)(node_modules|\.git|dist|build|vendor|__pycache__|\.venv|venv|target|coverage)\//;
const TEXT_FILE =
  /(\.(ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|rb|cs|php|ya?ml|json|toml|txt|env|properties|xml|gradle)|(^|\/)(Dockerfile|CODEOWNERS))$/;

/**
 * Unzips an uploaded repository in memory. Nothing is written to disk and nothing is executed.
 * Guards: entry count, per-file and total uncompressed size (checked before inflating, so a zip
 * bomb is refused rather than expanded), absolute or `..` paths, and non-text files are skipped.
 */
export function readZip(
  buffer: Uint8Array,
  limits: ZipLimits = DEFAULT_LIMITS,
): {
  files: RepoFiles;
  skipped: number;
} {
  let entries = 0;
  let declaredTotal = 0;
  let skipped = 0;
  const allNames: string[] = [];
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(buffer, {
      filter: (file) => {
        entries += 1;
        if (entries > limits.maxFiles) throw new ZipError(`more than ${limits.maxFiles} files`);
        const name = file.name.replaceAll('\\', '/');
        allNames.push(name);
        const keep =
          !name.endsWith('/') &&
          !name.startsWith('/') &&
          !name.split('/').includes('..') &&
          !SKIP_DIRS.test(name) &&
          TEXT_FILE.test(name) &&
          file.originalSize <= limits.maxFileBytes;
        if (!keep) {
          skipped += 1;
          return false;
        }
        declaredTotal += file.originalSize;
        if (declaredTotal > limits.maxTotalBytes) {
          throw new ZipError(`uncompressed size exceeds ${limits.maxTotalBytes / 1024 / 1024} MB`);
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError('not a readable .zip file');
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const files: RepoFiles = new Map();
  for (const [name, bytes] of Object.entries(unzipped)) {
    // A size header can lie; enforce the per-file limit on the real output too.
    if (bytes.byteLength > limits.maxFileBytes) {
      skipped += 1;
      continue;
    }
    files.set(name.replaceAll('\\', '/'), decoder.decode(bytes));
  }
  return { files: stripCommonRoot(files, allNames), skipped };
}

/**
 * GitHub-style zips wrap everything in one folder (repo-main/...); drop it. Decided on every
 * entry in the archive, not just the kept ones, so a lone service folder is never mistaken for it.
 */
function stripCommonRoot(files: RepoFiles, allNames: string[]): RepoFiles {
  const first = allNames[0]?.split('/')[0];
  if (first === undefined || allNames.some((n) => !n.startsWith(`${first}/`))) return files;
  return new Map([...files].map(([p, text]) => [p.slice(first.length + 1), text]));
}
