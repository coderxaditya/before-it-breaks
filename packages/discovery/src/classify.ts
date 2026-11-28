import type { Component, ContractType } from '@bib/engine';

// Heuristics that map a discovered service onto the workbook's vocabulary (type, domain,
// criticality), so the engine and UI treat discovered graphs exactly like the released data.
// They are guesses from names and images; the review screen lets a person correct them.

const INFRA_BY_IMAGE: [RegExp, Component['type']][] = [
  [/postgres|mysql|mariadb|mongo|cockroach|cassandra|dynamodb|mssql|oracle/, 'Database'],
  [/redis|memcached|valkey|keydb/, 'Cache'],
  [/kafka|redpanda|rabbitmq|nats|zookeeper|activemq|pulsar|sqs|kinesis/, 'Queue'],
];

const TYPE_BY_NAME: [RegExp, Component['type']][] = [
  [/gateway|proxy|ingress|edge|bff/, 'Gateway'],
  [/scheduler|cron/, 'Scheduler'],
  [/analytic|report|dashboard|metric|insight/, 'Reporting'],
  [/worker|consumer|notification|mailer|job/, 'Worker'],
  [/adapter|connector|integration/, 'Adapter'],
  [/policy|permission|rbac/, 'Policy'],
  [/(^|[-_])(db|database|pg|sql)([-_]|$)/, 'Database'],
  [/cache/, 'Cache'],
  [/queue|broker|bus/, 'Queue'],
];

const DOMAIN_BY_NAME: [RegExp, Component['domain']][] = [
  [/auth|user|identity|login|account|session|iam/, 'Identity'],
  [/payment|billing|invoice|charge|subscription|ledger/, 'Billing'],
  [/inventory|stock|shipping|fulfil|warehouse|delivery|logistic/, 'Fulfillment'],
  [/analytic|report|metric|insight|dashboard/, 'Analytics'],
  [/order|cart|checkout|catalog|product|shop|basket|price/, 'Commerce'],
];

export function classifyType(name: string, image: string | undefined): Component['type'] {
  const img = image?.toLowerCase() ?? '';
  for (const [pattern, type] of INFRA_BY_IMAGE) if (pattern.test(img)) return type;
  const n = name.toLowerCase();
  for (const [pattern, type] of TYPE_BY_NAME) if (pattern.test(n)) return type;
  return 'API';
}

export function classifyDomain(name: string): Component['domain'] {
  const n = name.toLowerCase();
  for (const [pattern, domain] of DOMAIN_BY_NAME) if (pattern.test(n)) return domain;
  return 'Platform';
}

/** Tier 0 = the business stops without it; Tier 2 = side features. */
export function classifyCriticality(
  type: Component['type'],
  domain: Component['domain'],
): Component['criticality'] {
  if (type === 'Gateway' || type === 'Database') return 'Tier 0';
  if (domain === 'Identity' || domain === 'Billing') return 'Tier 0';
  if (type === 'Reporting' || type === 'Worker' || domain === 'Analytics') return 'Tier 2';
  return 'Tier 1';
}

/** How a consumer talks to a provider, from what the provider is. */
export function contractFor(provider: Pick<Component, 'type' | 'domain'>): ContractType {
  if (provider.type === 'Database' || provider.type === 'Cache') return 'Data';
  if (provider.type === 'Queue') return 'Event';
  if (provider.domain === 'Identity') return 'Auth';
  return 'API';
}

export const isInfra = (type: Component['type']) =>
  type === 'Database' || type === 'Cache' || type === 'Queue';

/** Canonical form for matching names across compose, folders, URLs and env vars. */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replaceAll('_', '-')
    .replace(/-(service|svc|server|app)$/, '');
}
