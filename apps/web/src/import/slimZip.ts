import { strToU8, zipSync, type Zippable } from 'fflate';
import { readZip } from '@bib/discovery/zip';

/**
 * Largest zip the browser will open. It is read into memory once; only the source files are
 * kept, so a 600 MB repository zip slims to about 1–2 MB in under a second.
 */
export const MAX_BROWSER_ZIP_BYTES = 1536 * 1024 * 1024;

export interface SlimZip {
  zip: Uint8Array<ArrayBuffer>;
  keptFiles: number;
  skippedEntries: number;
}

/**
 * Real repository zips are mostly node_modules, .git, images and build output, none of which
 * the scanner reads. This keeps only the source and config files (with the same rules and
 * zip-bomb guards the server applies) and re-zips them, so a large repo uploads in seconds.
 * Entries go under one wrapper folder so the server never strips a real folder name.
 */
export async function slimZip(file: File): Promise<SlimZip> {
  const { files, skipped } = readZip(new Uint8Array(await file.arrayBuffer()));
  const entries: Zippable = {};
  for (const [path, text] of files) entries[`repo/${path}`] = strToU8(text);
  return { zip: zipSync(entries, { level: 6 }), keptFiles: files.size, skippedEntries: skipped };
}
