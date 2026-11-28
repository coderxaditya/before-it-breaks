import { parse as parseYaml } from 'yaml';
import type { Component, ContractType, Dataset, Dependency, Evidence, Strength } from '@bib/engine';
import {
  classifyCriticality,
  classifyDomain,
  classifyType,
  contractFor,
  isInfra,
  normalizeName,
} from './classify.js';
import { discoverModules } from './modules.js';
import type { RepoFiles } from './zip.js';

/** Why each component and edge exists: file + line or config key, for the review screen. */
export interface DiscoveryResult {
  /** services: separately deployed services (compose, service folders); modules: one app's modules. */
  mode: 'services' | 'modules';
  dataset: Dataset;
  sources: Record<string, string[]>;
  warnings: string[];
  stats: { files: number; codeFiles: number; components: number; dependencies: number };
}

interface Service {
  id: string;
  image?: string;
  /** Folder that holds its code ('' = whole repo), when known. */
  dir?: string;
  version: string;
  /** Env var name → raw value, from compose. */
  env: Map<string, string>;
  dependsOn: string[];
  sources: string[];
}

interface Finding {
  consumer: string;
  provider: string;
  contract?: ContractType;
  /** Strength suggested by this finding; undefined = this finding says nothing about it. */
  strength?: Strength;
  evidence: Evidence;
  source: string;
}

const MAX_EXTERNAL_NOTES = 12;
/** Folders whose manifests are never deployable services. */
const NOT_A_SERVICE_DIR =
  /(^|\/)(\.[^/]+|examples?|templates?|fixtures?|samples?|docs?|skills|scripts|tools|test|tests|e2e)(\/|$)/;
const COMPOSE_FILE = /(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/;
const MANIFEST =
  /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|go\.mod|pom\.xml|build\.gradle|Dockerfile)$/;
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|rb|cs|php)$/;
const SKIP_CODE = /(^|\/)(test|tests|__tests__|spec)(\/|$)|\.(test|spec)\.\w+$/;

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const joinPath = (base: string, rel: string) => {
  const parts = [...(base === '' ? [] : base.split('/')), ...rel.split('/')];
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
};
const clip = (text: string) => {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length > 110 ? `${t.slice(0, 107)}…` : t;
};
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Turns a repository's files into a dependency graph in the engine's Dataset format. */
export function discover(files: RepoFiles): DiscoveryResult {
  const warnings: string[] = [];
  const services = new Map<string, Service>();

  // 1. Services from docker-compose (the most explicit source).
  for (const [path, text] of files) {
    if (!COMPOSE_FILE.test(path)) continue;
    let doc: unknown;
    try {
      doc = parseYaml(text);
    } catch {
      warnings.push(`${path}: not valid YAML, skipped`);
      continue;
    }
    for (const [name, raw] of Object.entries(asRecord(asRecord(doc).services))) {
      const def = asRecord(raw);
      const build = def.build;
      const context = typeof build === 'string' ? build : asRecord(build).context;
      const env = new Map<string, string>();
      const environment = def.environment;
      if (Array.isArray(environment)) {
        for (const entry of environment) {
          if (typeof entry !== 'string') continue;
          const eq = entry.indexOf('=');
          if (eq > 0) env.set(entry.slice(0, eq), entry.slice(eq + 1));
        }
      } else {
        for (const [k, v] of Object.entries(asRecord(environment))) {
          if (typeof v === 'string' || typeof v === 'number') env.set(k, String(v));
        }
      }
      const dependsOnRaw = def.depends_on;
      const dependsOn = Array.isArray(dependsOnRaw)
        ? dependsOnRaw.filter((d): d is string => typeof d === 'string')
        : Object.keys(asRecord(dependsOnRaw));
      const image = typeof def.image === 'string' ? def.image : undefined;
      services.set(name, {
        id: name,
        image,
        dir: typeof context === 'string' ? joinPath(dirOf(path), context) : undefined,
        version: image?.includes(':') === true ? (image.split(':').pop() ?? 'unknown') : 'unknown',
        env,
        dependsOn,
        sources: [`${path} › services.${name}`],
      });
    }
  }

  // 2. Services from manifests (monorepo folders), for code not covered by compose.
  const knownDirs = new Set(
    [...services.values()].map((s) => s.dir).filter((d) => d !== undefined),
  );
  // With a manifest at the root, nested manifests are separate services only in a declared
  // monorepo; otherwise they are tooling, templates or examples inside one application.
  const rootIsApp = [...files.keys()].some((p) => MANIFEST.test(p) && !p.includes('/'));
  const nestedAreServices = !rootIsApp || isMonorepo(files);
  const manifestDirs = nestedAreServices
    ? [...new Set([...files.keys()].filter((p) => MANIFEST.test(p)).map(dirOf))]
        .filter((d) => d !== '' && !knownDirs.has(d) && !NOT_A_SERVICE_DIR.test(d))
        .sort()
    : [];
  for (const dir of manifestDirs) {
    // A folder nested inside another service folder belongs to that service.
    if (manifestDirs.some((other) => other !== dir && dir.startsWith(`${other}/`))) continue;
    if ([...knownDirs].some((k) => dir.startsWith(`${k}/`))) continue;
    const id = dir.split('/').pop() ?? dir;
    if (services.has(id)) continue;
    services.set(id, {
      id,
      dir,
      version: 'unknown',
      env: new Map(),
      dependsOn: [],
      sources: [`${dir}/ (manifest)`],
    });
  }
  if (services.size === 0 && [...files.keys()].some((p) => MANIFEST.test(p) && !p.includes('/'))) {
    services.set('app', {
      id: 'app',
      dir: '',
      version: 'unknown',
      env: new Map(),
      dependsOn: [],
      sources: ['repository root (manifest)'],
    });
  }

  // Versions from package.json; owners from CODEOWNERS.
  for (const service of services.values()) {
    if (service.dir === undefined) continue;
    const pkg = files.get(service.dir === '' ? 'package.json' : `${service.dir}/package.json`);
    if (pkg === undefined) continue;
    try {
      const version = asRecord(JSON.parse(pkg)).version;
      if (typeof version === 'string' && version !== '') service.version = version;
    } catch {
      warnings.push(`${service.dir}/package.json: not valid JSON`);
    }
  }
  const owners = parseCodeowners(files);

  // Name resolution: compose names, normalized names, folder names.
  const alias = new Map<string, string>();
  for (const s of services.values()) {
    alias.set(s.id.toLowerCase(), s.id);
    alias.set(normalizeName(s.id), s.id);
    if (s.dir !== undefined && s.dir !== '')
      alias.set(normalizeName(s.dir.split('/').pop() ?? ''), s.id);
  }
  const resolve = (name: string): string | undefined =>
    alias.get(name.toLowerCase()) ?? alias.get(normalizeName(name));

  const components = new Map<string, Component>();
  for (const s of services.values()) {
    const type = classifyType(s.id, s.image);
    const domain = classifyDomain(s.id);
    components.set(s.id, {
      id: s.id,
      name: s.id,
      domain,
      type,
      criticality: classifyCriticality(type, domain),
      version: s.version,
      owner: (s.dir !== undefined ? ownerFor(owners, s.dir) : undefined) ?? 'unknown',
    });
  }

  const findings: Finding[] = [];
  const externals = new Set<string>();

  // 3. Dependencies declared in compose: depends_on and connection URLs in environment.
  for (const s of services.values()) {
    for (const dep of s.dependsOn) {
      const provider = resolve(dep);
      if (provider !== undefined) {
        findings.push({
          consumer: s.id,
          provider,
          evidence: 'Confirmed',
          source: `docker-compose › ${s.id}.depends_on: ${dep}`,
        });
      }
    }
    for (const [key, value] of s.env) {
      for (const host of hostsIn(value)) {
        const provider = resolve(host);
        if (provider !== undefined) {
          findings.push({
            consumer: s.id,
            provider,
            evidence: 'Confirmed',
            source: `docker-compose › ${s.id}.environment.${key}`,
          });
        }
      }
    }
  }

  // 4. Dependencies used in code: env vars and URLs that point at another service.
  let codeFiles = 0;
  const topics = new Map<
    string,
    { producers: Set<string>; consumers: Set<string>; sources: string[] }
  >();
  for (const s of services.values()) {
    if (s.dir === undefined) continue;
    const prefix = s.dir === '' ? '' : `${s.dir}/`;
    for (const [path, text] of files) {
      if (!path.startsWith(prefix) || !CODE_FILE.test(path) || SKIP_CODE.test(path)) continue;
      // A file inside a nested service folder belongs to that service.
      if (
        [...services.values()].some(
          (o) =>
            o !== s &&
            o.dir !== undefined &&
            o.dir.startsWith(prefix) &&
            o.dir !== s.dir &&
            path.startsWith(`${o.dir}/`),
        )
      )
        continue;
      codeFiles += 1;
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        const where = `${path}:${index + 1} ${clip(line)}`;
        const targets = new Set<string>();
        for (const name of envNamesIn(line)) {
          const value = s.env.get(name);
          const hosts = value === undefined ? [] : hostsIn(value);
          const viaValue = hosts.map(resolve).filter((p) => p !== undefined);
          const viaName = viaValue.length === 0 ? resolve(stripEnvSuffix(name)) : undefined;
          for (const p of [...viaValue, ...(viaName === undefined ? [] : [viaName])])
            targets.add(p);
        }
        for (const host of hostsIn(line)) {
          const provider = resolve(host);
          if (provider !== undefined) targets.add(provider);
          else if (host.includes('.') && !/^(localhost|127\.|0\.0\.0\.0)/.test(host))
            externals.add(`${host} (called from ${s.id})`);
        }
        const strength = strengthAt(lines, index);
        for (const provider of targets) {
          if (provider !== s.id)
            findings.push({
              consumer: s.id,
              provider,
              strength,
              evidence: 'Inferred',
              source: where,
            });
        }
        collectTopics(line, s.id, where, topics);
      });
    }
  }

  // 5. Event dependencies: a topic's consumers depend on its producers.
  for (const [topic, t] of topics) {
    for (const consumer of t.consumers) {
      for (const producer of t.producers) {
        if (consumer === producer) continue;
        findings.push({
          consumer,
          provider: producer,
          contract: 'Event',
          strength: 'Soft',
          evidence: 'Inferred',
          source: `topic "${topic}": ${t.sources.join(' | ')}`,
        });
      }
    }
  }

  const external = [...externals].sort();
  for (const e of external.slice(0, MAX_EXTERNAL_NOTES))
    warnings.push(`external dependency not modelled: ${e}`);
  if (external.length > MAX_EXTERNAL_NOTES) {
    warnings.push(`…and ${external.length - MAX_EXTERNAL_NOTES} more external hosts`);
  }
  // One application rather than a set of services: map its modules and imports instead.
  if (services.size < 2) {
    const only = [...services.values()][0];
    const scope = only?.dir ?? '';
    const scoped: RepoFiles =
      scope === ''
        ? files
        : new Map(
            [...files]
              .filter(([p]) => p.startsWith(`${scope}/`))
              .map(([p, t]) => [p.slice(scope.length + 1), t]),
          );
    const graph = discoverModules(scoped);
    if (graph.components.length > 0) {
      return {
        mode: 'modules',
        dataset: {
          components: graph.components,
          dependencies: graph.dependencies,
          telemetry: [],
          changes: [],
          rules: [],
        },
        sources: graph.sources,
        warnings: [
          `no separate services found${only === undefined ? '' : ` (one application: ${only.id})`}; mapped its modules and their imports instead`,
          ...warnings,
        ],
        stats: {
          files: files.size,
          codeFiles,
          components: graph.components.length,
          dependencies: graph.dependencies.length,
        },
      };
    }
  }

  const { dependencies, sources } = merge(findings, components);
  for (const s of services.values()) sources[s.id] = s.sources;

  return {
    mode: 'services',
    dataset: {
      components: [...components.values()].sort((a, b) => a.id.localeCompare(b.id)),
      dependencies,
      telemetry: [],
      changes: [],
      rules: [],
    },
    sources,
    warnings,
    stats: {
      files: files.size,
      codeFiles,
      components: components.size,
      dependencies: dependencies.length,
    },
  };
}

/** npm/yarn workspaces, pnpm, turbo, nx, lerna or a Go workspace: one repo, several packages. */
function isMonorepo(files: RepoFiles): boolean {
  if (
    ['pnpm-workspace.yaml', 'turbo.json', 'nx.json', 'lerna.json', 'go.work'].some((f) =>
      files.has(f),
    )
  ) {
    return true;
  }
  try {
    const pkg = JSON.parse(files.get('package.json') ?? '{}') as { workspaces?: unknown };
    return pkg.workspaces !== undefined;
  } catch {
    return false;
  }
}

/** Hosts named in connection strings: http://orders:4100, postgres://u:p@db:5432/x, kafka:9092. */
function hostsIn(text: string): string[] {
  const hosts: string[] = [];
  for (const m of text.matchAll(/[a-z][a-z0-9+.-]*:\/\/(?:[^@\s/'"`]*@)?([A-Za-z0-9._-]+)/gi)) {
    // Skip placeholders like https://... in comments and docs.
    if (m[1] !== undefined && /[A-Za-z]/.test(m[1])) hosts.push(m[1]);
  }
  // Bare host:port, as in KAFKA_BROKERS=kafka:9092 (only when the whole value looks like that).
  const bare = /^\s*([A-Za-z][A-Za-z0-9._-]*):\d{2,5}\s*$/.exec(text);
  if (bare?.[1] !== undefined) hosts.push(bare[1]);
  return hosts;
}

/** UPPER_SNAKE names a line reads from the environment: process.env.X, os.environ["X"], ${X}. */
function envNamesIn(line: string): string[] {
  const names = new Set<string>();
  const patterns = [
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
    /os\.environ(?:\.get)?[[(]\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
    /os\.getenv\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
    /os\.Getenv\(\s*"([A-Z][A-Z0-9_]*)"/g,
    /System\.getenv\(\s*"([A-Z][A-Z0-9_]*)"/g,
    /\$\{\s*([A-Z][A-Z0-9_]*)\s*\}/g,
  ];
  for (const p of patterns)
    for (const m of line.matchAll(p)) if (m[1] !== undefined) names.add(m[1]);
  return [...names];
}

/** ORDERS_URL → orders, ORDERS_DB_URL → orders-db. */
function stripEnvSuffix(name: string): string {
  return name.replace(/_(BASE_URL|SERVICE_URL|URL|URI|HOST|ADDR|ADDRESS|ENDPOINT|BROKERS?)$/, '');
}

/**
 * Hard unless the call sits in a try block whose catch/except falls back (returns a default or
 * a cached value), or a circuit breaker is used: then the caller survives an outage → Soft.
 */
function strengthAt(lines: string[], index: number): Strength {
  const near = lines.slice(Math.max(0, index - 3), index + 4).join('\n');
  if (/circuit|breaker|opossum|resilience4j|pybreaker/i.test(near)) return 'Soft';
  let tryLine = -1;
  for (let i = index; i >= Math.max(0, index - 6); i -= 1) {
    const l = lines[i] ?? '';
    if (/^\s*try\s*[{:]/.test(l) || /\btry\s*\{/.test(l)) {
      tryLine = i;
      break;
    }
    if (i < index && /^\s*(async\s+)?(function|def|func)\b|=>\s*\{\s*$/.test(l)) break;
  }
  if (tryLine === -1) return 'Hard';
  for (let i = index + 1; i <= Math.min(lines.length - 1, index + 12); i += 1) {
    if (/\b(catch|except)\b/.test(lines[i] ?? '')) {
      const handler = lines.slice(i, i + 5).join('\n');
      if (/\bthrow\b|\braise\b/.test(handler) && !/fall ?back|cache|default/i.test(handler))
        return 'Hard';
      return /return|fall ?back|cache|default|pass\b/i.test(handler) ? 'Soft' : 'Hard';
    }
  }
  return 'Hard';
}

const TOPIC = /^[a-z][a-z0-9._-]{2,}$/;
const CONSUMER_LINE =
  /subscribe|KafkaConsumer|\bconsume|listen|@KafkaListener|basic_consume|on_message/i;
const PRODUCER_LINE = /\.send\(|publish|produce|basic_publish|\.emit\(/i;

function collectTopics(
  line: string,
  service: string,
  where: string,
  topics: Map<string, { producers: Set<string>; consumers: Set<string>; sources: string[] }>,
): void {
  const role = CONSUMER_LINE.test(line)
    ? 'consumers'
    : PRODUCER_LINE.test(line)
      ? 'producers'
      : null;
  if (role === null) return;
  for (const m of line.matchAll(/['"`]([^'"`\s]+)['"`]/g)) {
    const name = m[1];
    if (name === undefined || !TOPIC.test(name) || name.includes('/')) continue;
    const t = topics.get(name) ?? { producers: new Set(), consumers: new Set(), sources: [] };
    t[role].add(service);
    t.sources.push(where);
    topics.set(name, t);
  }
}

const EVIDENCE_RANK: Record<Evidence, number> = { Confirmed: 0, Observed: 1, Inferred: 2 };

/**
 * One edge per (consumer, provider, contract). Evidence: Confirmed if any config declares it,
 * else Inferred. Strength: Soft if any use survives failure; Hard if any use does not, or the
 * provider is infrastructure; otherwise Unknown.
 */
function merge(
  findings: Finding[],
  components: Map<string, Component>,
): { dependencies: Dependency[]; sources: Record<string, string[]> } {
  const groups = new Map<
    string,
    { consumer: string; provider: string; contract: ContractType; items: Finding[] }
  >();
  for (const f of findings) {
    const provider = components.get(f.provider);
    if (provider === undefined || f.consumer === f.provider) continue;
    const contract = f.contract ?? contractFor(provider);
    const key = `${f.consumer}|${f.provider}|${contract}`;
    const g = groups.get(key) ?? {
      consumer: f.consumer,
      provider: f.provider,
      contract,
      items: [],
    };
    g.items.push(f);
    groups.set(key, g);
  }

  const sorted = [...groups.values()].sort(
    (a, b) =>
      a.consumer.localeCompare(b.consumer) ||
      a.provider.localeCompare(b.provider) ||
      a.contract.localeCompare(b.contract),
  );
  const dependencies: Dependency[] = [];
  const sources: Record<string, string[]> = {};
  sorted.forEach((g, i) => {
    const id = `D${String(i + 1).padStart(3, '0')}`;
    const evidence =
      g.items.map((f) => f.evidence).sort((a, b) => EVIDENCE_RANK[a] - EVIDENCE_RANK[b])[0] ??
      'Inferred';
    const said = g.items.map((f) => f.strength).filter((s) => s !== undefined);
    const providerType = components.get(g.provider)?.type ?? 'API';
    const strength: Strength = said.includes('Soft')
      ? 'Soft'
      : said.includes('Hard') || isInfra(providerType)
        ? 'Hard'
        : 'Unknown';
    dependencies.push({
      id,
      consumerId: g.consumer,
      providerId: g.provider,
      contractType: g.contract,
      strength,
      evidence,
    });
    sources[id] = [...new Set(g.items.map((f) => f.source))];
  });
  return { dependencies, sources };
}

function parseCodeowners(files: RepoFiles): [string, string][] {
  const text =
    files.get('CODEOWNERS') ?? files.get('.github/CODEOWNERS') ?? files.get('docs/CODEOWNERS');
  if (text === undefined) return [];
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => l.split(/\s+/))
    .filter((parts) => parts.length >= 2)
    .map(([pattern = '', owner = '']) => [
      pattern.replace(/^\/|\/$|\*+$/g, '').replace(/\/$/, ''),
      owner.replace(/^@/, ''),
    ]);
}

/** Last matching CODEOWNERS rule wins, as on GitHub. */
function ownerFor(rules: [string, string][], dir: string): string | undefined {
  let owner: string | undefined;
  for (const [pattern, who] of rules) {
    if (pattern === '' || dir === pattern || dir.startsWith(`${pattern}/`)) owner = who;
  }
  return owner;
}
