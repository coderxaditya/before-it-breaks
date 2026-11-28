import type {
  BatchScore,
  ChangeOutcome,
  ChangePlan,
  Dataset,
  ChangeRequest,
  ChangeType,
  Component,
  Dependency,
  EdgeTelemetry,
  ImpactResult,
  PrioritizedComponent,
  ReleaseAnalysis,
  Risk,
  Rule,
  TelemetryInsights,
} from '@bib/engine';
import { accessToken } from './auth/supabase.js';

export interface GraphDependency extends Dependency {
  edgeRisk: Risk;
  telemetry: EdgeTelemetry | null;
}

export interface GraphResponse {
  components: Component[];
  dependencies: GraphDependency[];
  changes: ChangeRequest[];
  rules: Rule[];
  changeTypes: ChangeType[];
}

export interface AnalyzeResponse {
  change: { componentId: string; changeType: ChangeType };
  component: Component;
  results: ImpactResult[];
  plan: ChangePlan;
}

export interface ReleaseResponse extends ReleaseAnalysis {
  testFirst: PrioritizedComponent[];
  ownersToNotify: string[];
}

export interface DiscoverResponse {
  /** services: separately deployed services; modules: one application's modules and imports. */
  mode: 'services' | 'modules';
  dataset: Dataset;
  /** Component id or edge id → where it was found (file:line or compose key). */
  sources: Record<string, string[]>;
  warnings: string[];
  stats: { files: number; codeFiles: number; components: number; dependencies: number };
  skipped: number;
}

export interface SummaryRow {
  change_id: string;
  changed_component: string;
  change_type: string;
  status: string;
  affected: number;
  high: number;
  degraded: number;
  uncertain: number;
  error: string;
}

export interface BenchmarkResponse {
  graphSource: 'input' | 'bundled';
  skipped: string[];
  score: BatchScore | null;
  summary: SummaryRow[];
  outcomes: ChangeOutcome[];
}

/** Revoking in the same tick can cancel the download in some browsers. */
function revokeLater(url: string): void {
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** A problem+json error from the API, kept whole so the UI can list every problem. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly problems: string[],
  ) {
    super(title);
  }
}

/**
 * Where the API lives. Empty (the default) means same origin: the Vite proxy locally, or the
 * Vercel api service. Set VITE_API_URL at build time to use a separately hosted API (Render).
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

/** fetch with the signed-in user's Supabase access token, when login is enabled. */
async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  const headers = new Headers(init.headers);
  if (token !== null) headers.set('authorization', `Bearer ${token}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await authedFetch(path, init);
  } catch {
    throw new ApiError(
      0,
      API_BASE === ''
        ? 'The API is not reachable. Is `pnpm dev` running?'
        : 'The API is not reachable. A sleeping free-tier server can take up to a minute to wake: try again shortly.',
      [],
    );
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      title?: string;
      detail?: string;
      problems?: string[];
    };
    throw new ApiError(
      res.status,
      body.title ??
        (res.status === 413
          ? 'The upload is larger than the server accepts.'
          : `Request failed (${res.status})`),
      body.problems ?? (body.detail === undefined ? [] : [body.detail]),
    );
  }
  return (await res.json()) as T;
}

export const fetchGraph = () => request<GraphResponse>('/api/graph');
export const fetchInsights = () => request<TelemetryInsights>('/api/telemetry-insights');

export const analyze = (componentId: string, changeType: ChangeType) =>
  request<AnalyzeResponse>('/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ componentId, changeType }),
  });

export const analyzeReleaseApi = (changes: { componentId: string; changeType: ChangeType }[]) =>
  request<ReleaseResponse>('/api/release', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changes }),
  });

export const discoverRepo = (zip: Uint8Array<ArrayBuffer>) =>
  request<DiscoverResponse>('/api/discover', {
    method: 'POST',
    headers: { 'content-type': 'application/zip' },
    body: new Blob([zip], { type: 'application/zip' }),
  });

export const discoverSample = () =>
  request<DiscoverResponse>('/api/discover/sample', { method: 'POST' });

const uploadHeaders = (file: File) => ({
  'content-type': file.name.toLowerCase().endsWith('.csv')
    ? 'text/csv'
    : 'application/octet-stream',
});

export const runBenchmarkUpload = (file: File) =>
  request<BenchmarkResponse>('/api/benchmark', {
    method: 'POST',
    headers: uploadHeaders(file),
    body: file,
  });

/** Re-runs the upload asking for a file, and saves it. */
export async function downloadBenchmark(file: File, format: 'csv' | 'xlsx'): Promise<void> {
  const res = await authedFetch(`/api/benchmark?format=${format}`, {
    method: 'POST',
    headers: uploadHeaders(file),
    body: file,
  });
  if (!res.ok) throw new ApiError(res.status, 'Export failed', []);
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `results.${format}`;
  link.click();
  revokeLater(url);
}

export function downloadJson(data: unknown, name: string): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  revokeLater(url);
}
