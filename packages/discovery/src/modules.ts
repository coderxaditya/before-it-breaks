import type { Component, Dependency } from '@bib/engine';
import { classifyDomain, contractFor } from './classify.js';
import type { RepoFiles } from './zip.js';

// Module mode: for a single application (a monolith such as a Next.js or Django app) the useful
// graph is between its own modules, linked by imports, plus the external services it uses.
// Imports are written in the code, so those edges are Confirmed; a lazy import() is Soft.

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/;
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py'];
const SKIP =
  /(^|\/)(test|tests|__tests__|spec|e2e|__mocks__|stories|examples?|templates?|fixtures?|skills)(\/|$)|\.(test|spec|stories|d)\.\w+$|(^|\/)\.[^/]+\//;
const CONFIG_FILE = /\.config\.\w+$|^(next-env\.d\.ts|setup\.py)$/;

/** Well-known SDKs → the external service they talk to. */
const SDKS: [RegExp, string, Component['type'], Component['domain']][] = [
  [/^@supabase\//, 'supabase', 'Database', 'Identity'],
  [/^(@prisma\/client|prisma)$/, 'database', 'Database', 'Platform'],
  [
    /^(pg|postgres|mysql2?|mongodb|mongoose|drizzle-orm|psycopg2?|sqlalchemy|django\.db)/,
    'database',
    'Database',
    'Platform',
  ],
  [/^(redis|ioredis|@upstash\/redis)$/, 'redis', 'Cache', 'Platform'],
  [/^(kafkajs|amqplib|bullmq|@aws-sdk\/client-sqs|celery)$/, 'queue', 'Queue', 'Platform'],
  [/^(stripe|@stripe\/|razorpay)/, 'payments-provider', 'Adapter', 'Billing'],
  [
    /^(next-auth|@auth\/|@clerk\/|firebase\/auth|@auth0\/|passport)/,
    'auth-provider',
    'Policy',
    'Identity',
  ],
  [
    /^(openai|@anthropic-ai\/sdk|@google\/genai|@ai-sdk\/|ai$|groq-sdk|cohere-ai)/,
    'llm-provider',
    'Adapter',
    'Platform',
  ],
  [/^(resend|@sendgrid\/|nodemailer|postmark)/, 'email-provider', 'Adapter', 'Platform'],
  [
    /^(posthog|@vercel\/analytics|mixpanel|@segment\/)/,
    'analytics-provider',
    'Adapter',
    'Analytics',
  ],
  [/^(@aws-sdk\/client-s3|@vercel\/blob|cloudinary|uploadthing)/, 'storage', 'Adapter', 'Platform'],
  [/^(twilio)$/, 'sms-provider', 'Adapter', 'Platform'],
  [/^(firebase|firebase-admin)/, 'firebase', 'Database', 'Platform'],
];

export interface ModuleGraph {
  components: Component[];
  dependencies: Dependency[];
  sources: Record<string, string[]>;
}

/** Component ids allow [A-Za-z0-9_.:-]: app/(shop)/[id] → app.shop.id */
function toId(path: string): string {
  return path
    .split('/')
    .map((seg) => seg.replace(/[^A-Za-z0-9_.:-]+/g, '').replace(/^\.+/, ''))
    .filter((seg) => seg !== '')
    .join('.');
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
function joinPath(base: string, rel: string): string {
  const out: string[] = [];
  for (const part of [...(base === '' ? [] : base.split('/')), ...rel.split('/')]) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/**
 * The module a file belongs to: its first two folders below an optional src/ root
 * (app/dashboard, components/ui, lib); a file at the root is its own module.
 */
function moduleOf(path: string, srcRoot: string): string {
  const rel =
    srcRoot !== '' && path.startsWith(`${srcRoot}/`) ? path.slice(srcRoot.length + 1) : path;
  const dirs = rel.split('/').slice(0, -1);
  if (dirs.length === 0) return rel.replace(/\.\w+$/, '');
  return dirs.slice(0, 2).join('/');
}

/** tsconfig/jsconfig "paths" such as "@/*": ["./src/*"]; defaults to "@/" → src root. */
function aliases(files: RepoFiles, srcRoot: string): [string, string][] {
  const found: [string, string][] = [];
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    const text = files.get(name);
    if (text === undefined) continue;
    try {
      // tsconfig allows comments and trailing commas.
      const clean = text
        .replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1')
        .replace(/,(\s*[}\]])/g, '$1');
      const paths = (
        JSON.parse(clean) as { compilerOptions?: { paths?: Record<string, string[]> } }
      ).compilerOptions?.paths;
      for (const [key, targets] of Object.entries(paths ?? {})) {
        const target = targets[0];
        if (target === undefined || !key.endsWith('*')) continue;
        found.push([key.slice(0, -1), joinPath('', target.replace(/\*$/, ''))]);
      }
    } catch {
      // Unparseable tsconfig: fall back to the default alias below.
    }
  }
  if (!found.some(([prefix]) => prefix === '@/')) found.push(['@/', srcRoot]);
  if (!found.some(([prefix]) => prefix === '~/')) found.push(['~/', srcRoot]);
  return found;
}

/** [pattern, lazy]: a lazy import() lets the caller keep working without the target. */
const JS_IMPORTS: [RegExp, boolean][] = [
  [/(?:^|[^\w.])import\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/g, false],
  [/(?:^|[^\w.])export\s+(?:type\s+)?[\w*{}\s,]+\s+from\s+['"]([^'"]+)['"]/g, false],
  [/(?:^|[^\w.])require\(\s*['"]([^'"]+)['"]\s*\)/g, false],
  [/(?:^|[^\w.])import\(\s*['"]([^'"]+)['"]\s*\)/g, true],
];
const PY_IMPORTS: [RegExp, boolean][] = [
  [/^\s*from\s+(\.*[\w.]*)\s+import\s/gm, false],
  [/^\s*import\s+([\w.]+)(?:\s+as\s+\w+)?\s*$/gm, false],
];

/** Python: "pkg.mod" → pkg/mod; ".mod" → sibling; "..mod" → one folder up. */
function pythonBase(from: string, spec: string): string {
  const dots = /^\.*/.exec(spec)?.[0].length ?? 0;
  const rest = spec.slice(dots).replaceAll('.', '/');
  if (dots === 0) return rest;
  let dir = dirOf(from);
  for (let i = 1; i < dots; i += 1) dir = dirOf(dir);
  return joinPath(dir, rest);
}

export function discoverModules(files: RepoFiles): ModuleGraph {
  const codeFiles = [...files.keys()].filter(
    (p) => CODE.test(p) && !SKIP.test(p) && !CONFIG_FILE.test(p.split('/').pop() ?? ''),
  );
  const srcRoot = codeFiles.some((p) => p.startsWith('src/')) ? 'src' : '';
  const alias = aliases(files, srcRoot);
  const exists = (p: string) => files.has(p);
  const isDir = (p: string) => p !== '' && codeFiles.some((f) => f.startsWith(`${p}/`));

  /** Repo path an import points at, or null for a package / unresolved import. */
  const resolve = (from: string, spec: string, python: boolean): string | null => {
    let base: string | null = null;
    if (python) base = pythonBase(from, spec);
    else if (spec.startsWith('.')) base = joinPath(dirOf(from), spec);
    else {
      const hit = alias.find(([prefix]) => spec.startsWith(prefix));
      if (hit !== undefined) base = joinPath(hit[1], spec.slice(hit[0].length));
    }
    if (base === null) return null;
    for (const ext of ['', ...EXTENSIONS]) if (exists(base + ext)) return base + ext;
    for (const ext of EXTENSIONS)
      if (exists(`${base}/index${ext}`) || exists(`${base}/__init__${ext}`))
        return `${base}/index${ext}`;
    return isDir(base) ? `${base}/index` : null;
  };

  const modules = new Map<string, { files: number }>();
  const edges = new Map<
    string,
    { from: string; to: string; lazy: boolean; seen: Set<string>; sources: string[]; count: number }
  >();
  const externals = new Map<string, { type: Component['type']; domain: Component['domain'] }>();

  for (const path of codeFiles) {
    const mod = moduleOf(path, srcRoot);
    modules.set(mod, { files: (modules.get(mod)?.files ?? 0) + 1 });
    const python = path.endsWith('.py');
    const text = files.get(path) ?? '';
    const lines = text.split('\n');
    for (const [pattern, lazy] of python ? PY_IMPORTS : JS_IMPORTS) {
      for (const m of text.matchAll(pattern)) {
        const spec = m[1];
        if (spec === undefined) continue;
        const line = text.slice(0, m.index).split('\n').length;
        const where = `${path}:${line} ${(lines[line - 1] ?? '').trim().slice(0, 100)}`;
        let target: string | null = null;
        const local = resolve(path, spec, python);
        if (local !== null) target = moduleOf(local, srcRoot);
        else {
          const sdk = SDKS.find(([p]) => p.test(spec));
          if (sdk !== undefined) {
            target = `ext:${sdk[1]}`;
            externals.set(target, { type: sdk[2], domain: sdk[3] });
          }
        }
        if (target === null || target === mod) continue;
        const key = `${mod}|${target}`;
        const e = edges.get(key) ?? {
          from: mod,
          to: target,
          lazy: true,
          seen: new Set<string>(),
          sources: [],
          count: 0,
        };
        // The same statement can match more than one pattern: count it and cite it once.
        if (e.seen.has(where)) continue;
        e.seen.add(where);
        e.lazy &&= lazy;
        e.count += 1;
        if (e.sources.length < 3) e.sources.push(where);
        edges.set(key, e);
      }
    }
  }

  // Criticality from fan-in: the more modules import something, the more a change to it breaks.
  const fanIn = new Map<string, number>();
  for (const e of edges.values()) fanIn.set(e.to, (fanIn.get(e.to) ?? 0) + 1);
  const tier = (name: string): Component['criticality'] => {
    const n = fanIn.get(name) ?? 0;
    return n >= 5 ? 'Tier 0' : n >= 2 ? 'Tier 1' : 'Tier 2';
  };

  const components = new Map<string, Component>();
  for (const [name] of modules) {
    components.set(name, {
      id: toId(name),
      name,
      domain: classifyDomain(name),
      type: moduleType(name),
      criticality: tier(name),
      version: 'module',
      owner: 'unknown',
    });
  }
  for (const [name, ext] of externals) {
    const label = name.slice('ext:'.length);
    components.set(name, {
      id: `ext.${label}`,
      name: `${label} (external)`,
      domain: ext.domain,
      type: ext.type,
      criticality: tier(name),
      version: 'external',
      owner: 'external',
    });
  }

  const sources: Record<string, string[]> = {};
  for (const [name, c] of components) {
    sources[c.id] = name.startsWith('ext:')
      ? ['imported SDK (package dependency)']
      : [`${modules.get(name)?.files ?? 0} code file(s) under ${name}/`];
  }
  const dependencies: Dependency[] = [];
  [...edges.values()]
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .forEach((e, i) => {
      const from = components.get(e.from);
      const to = components.get(e.to);
      if (from === undefined || to === undefined) return;
      const id = `M${String(i + 1).padStart(3, '0')}`;
      dependencies.push({
        id,
        consumerId: from.id,
        providerId: to.id,
        contractType: contractFor(to),
        strength: e.lazy ? 'Soft' : 'Hard',
        evidence: 'Confirmed',
      });
      sources[id] = [`${e.count} import(s)`, ...e.sources];
    });

  return {
    components: [...components.values()].sort((a, b) => a.id.localeCompare(b.id)),
    dependencies,
    sources,
  };
}

function moduleType(name: string): Component['type'] {
  const n = name.toLowerCase();
  if (/^(app|pages)\/api|(^|\/)(api|routes|controllers|handlers)(\/|$)/.test(n)) return 'API';
  if (/^(app|pages)(\/|$)|(^|\/)(views|screens)(\/|$)/.test(n)) return 'Gateway';
  if (/(^|\/)(db|database|models|prisma|schema|migrations)(\/|$)/.test(n)) return 'Database';
  if (/(^|\/)(store|stores|state|cache)(\/|$)/.test(n)) return 'Cache';
  if (/(^|\/)(jobs|workers|tasks|queues)(\/|$)/.test(n)) return 'Worker';
  if (/(^|\/)(auth|middleware|policies|permissions)(\/|$)|^middleware$/.test(n)) return 'Policy';
  if (/(^|\/)(components|ui|hooks)(\/|$)/.test(n)) return 'Adapter';
  return 'API';
}
