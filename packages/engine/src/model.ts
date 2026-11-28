import { z } from 'zod';

// Enum values are copied exactly from PS04_Before_It_Breaks.xlsx (see docs/data-notes.md).
// Never add a value here that the workbook or its Rules sheet does not use.

export const DOMAINS = [
  'Identity',
  'Commerce',
  'Fulfillment',
  'Billing',
  'Analytics',
  'Platform',
] as const;
export const COMPONENT_TYPES = [
  'Gateway',
  'API',
  'Worker',
  'Database',
  'Cache',
  'Queue',
  'Adapter',
  'Scheduler',
  'Reporting',
  'Policy',
] as const;
export const CRITICALITIES = ['Tier 0', 'Tier 1', 'Tier 2'] as const;

/** Dependencies.contract_type; R2 names exactly these four. */
export const CONTRACT_TYPES = ['API', 'Data', 'Event', 'Auth'] as const;
/** Dependencies.strength */
export const STRENGTHS = ['Hard', 'Soft', 'Unknown'] as const;
/** Dependencies.evidence */
export const EVIDENCE = ['Confirmed', 'Observed', 'Inferred'] as const;
/** Telemetry.status */
export const CALL_STATUSES = ['OK', 'Timeout', 'Retry'] as const;

/**
 * Changes.change_type. The practice sheet uses Unavailable plus four "<X> incompatible" values.
 * "Data incompatible" never appears in the practice sheet, but R2 lists Data as a matchable
 * contract type, so a held-out change may use it; accepting it avoids rejecting valid jury input.
 */
export const CHANGE_TYPES = [
  'Unavailable',
  'API incompatible',
  'Data incompatible',
  'Event incompatible',
  'Auth incompatible',
  'Schema incompatible',
] as const;
export const URGENCIES = ['Planned', 'Emergency'] as const;

/** Output labels from R4, strongest first. */
export const RISKS = ['High', 'Degraded', 'Uncertain'] as const;

// The workbook uses S001-style ids; any plain token is accepted so a held-out graph with another
// id style still loads. Unknown ids are caught by the referential checks, not by this pattern.
const componentId = z.string().regex(/^[A-Za-z0-9_.:-]+$/, 'expected a component id like S001');

export const componentSchema = z.object({
  id: componentId,
  name: z.string().min(1),
  domain: z.enum(DOMAINS),
  type: z.enum(COMPONENT_TYPES),
  criticality: z.enum(CRITICALITIES),
  version: z.string().min(1),
  owner: z.string().min(1),
});

/** An edge consumer → provider: the consumer relies on the provider (R1). */
export const dependencySchema = z.object({
  id: z.string().min(1),
  consumerId: componentId,
  providerId: componentId,
  contractType: z.enum(CONTRACT_TYPES),
  strength: z.enum(STRENGTHS),
  evidence: z.enum(EVIDENCE),
});

export const telemetrySchema = z.object({
  id: z.string().min(1),
  timestamp: z.string().min(1),
  consumerId: componentId,
  providerId: componentId,
  calls: z.number().int().nonnegative(),
  status: z.enum(CALL_STATUSES),
  latencyMs: z.number().nonnegative(),
});

export const changeSchema = z.object({
  id: z.string().min(1),
  componentId,
  changeType: z.enum(CHANGE_TYPES),
  description: z.string().optional(),
  urgency: z.enum(URGENCIES).optional(),
});

export const ruleSchema = z.object({
  id: z.string().regex(/^R\d+$/),
  description: z.string().min(1),
});

export type ContractType = (typeof CONTRACT_TYPES)[number];
export type Strength = (typeof STRENGTHS)[number];
export type Evidence = (typeof EVIDENCE)[number];
export type ChangeType = (typeof CHANGE_TYPES)[number];
export type Risk = (typeof RISKS)[number];

export type Component = z.infer<typeof componentSchema>;
export type Dependency = z.infer<typeof dependencySchema>;
export type TelemetryObservation = z.infer<typeof telemetrySchema>;
export type ChangeRequest = z.infer<typeof changeSchema>;
export type Rule = z.infer<typeof ruleSchema>;

export interface Dataset {
  components: Component[];
  dependencies: Dependency[];
  telemetry: TelemetryObservation[];
  changes: ChangeRequest[];
  rules: Rule[];
}

/** The normalized dataset file (data/normalized/dataset.json), re-validated when loaded. */
export const datasetSchema = z.object({
  components: z.array(componentSchema),
  dependencies: z.array(dependencySchema),
  telemetry: z.array(telemetrySchema),
  changes: z.array(changeSchema),
  rules: z.array(ruleSchema),
});
