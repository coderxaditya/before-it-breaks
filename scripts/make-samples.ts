// Writes rehearsal inputs for benchmark mode into data/samples/.
// The Expected sheet comes from the hand traces in docs/evaluation.md, not from the engine,
// so scoring it is an independent check. Usage: pnpm samples
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import * as XLSX from 'xlsx';

const out = resolve(import.meta.dirname, '../data/samples');

const changes = [
  { change_id: 'CH036', component_id: 'S034', change_type: 'Unavailable' },
  { change_id: 'CH003', component_id: 'S002', change_type: 'Event incompatible' },
  { change_id: 'CH007', component_id: 'S002', change_type: 'Schema incompatible' },
  { change_id: 'CH026', component_id: 'S060', change_type: 'API incompatible' },
  { change_id: 'CH027', component_id: 'S060', change_type: 'Auth incompatible' },
  { change_id: 'CH032', component_id: 'S052', change_type: 'Auth incompatible' },
];
const expected = [
  ['CH036', 'S032', 'High'],
  ['CH036', 'S037', 'Degraded'],
  ['CH036', 'S038', 'High'],
  ['CH036', 'S039', 'High'],
  ['CH003', 'S003', 'High'],
  ['CH007', 'S001', 'Degraded'],
  ['CH007', 'S003', 'High'],
  ['CH026', 'S051', 'High'],
  ['CH027', 'S052', 'Uncertain'],
  ['CH027', 'S057', 'Uncertain'],
  ['CH027', 'S058', 'Uncertain'],
  ['CH027', 'S059', 'Uncertain'],
].map(([change_id, component_id, risk]) => ({ change_id, component_id, risk }));

const book = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(changes), 'Changes');
XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(expected), 'Expected');
await writeFile(
  `${out}/hand-traced-with-key.xlsx`,
  XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array,
);

// Messy jury-style CSV: odd casing and separators, an unknown component, an unknown change
// type, a duplicate id, and a never-seen-in-practice "Data incompatible" change.
await writeFile(
  `${out}/messy-input.csv`,
  [
    'Change ID,Component_ID,change type,description',
    'U01, s006 ,unavailable,lower case and spaces',
    'U02,S024,auth_incompatible,underscores',
    'U03,S999,Unavailable,unknown component',
    'U04,S002,Deleted,unknown change type',
    'U02,S001,Unavailable,duplicate id',
    'U05,S006,Data incompatible,valid per R2 though unused in practice',
    '',
  ].join('\n'),
);
// The sample codebase for discovery, zipped the way GitHub's "Download ZIP" wraps a repo.
const repo = 'shop-microservices';
const entries: Zippable = {};
for (const entry of await readdir(`${out}/${repo}`, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = `${entry.parentPath}/${entry.name}`;
  entries[`${repo}/${path.slice(`${out}/${repo}/`.length)}`] = new Uint8Array(await readFile(path));
}
// Fixed timestamps keep the zip byte-identical across runs.
await writeFile(
  `${out}/${repo}.zip`,
  zipSync(entries, { mtime: new Date('2026-11-28T00:00:00Z') }),
);

console.log(`Wrote samples to ${out}`);
