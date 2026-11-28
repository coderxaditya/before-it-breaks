import {
  CONTRACT_TYPES,
  RISKS,
  type ChangeType,
  type ContractType,
  type Dependency,
  type Risk,
} from './model.js';

/**
 * R2: which first-hop contract types a change exposes.
 * "Unavailable affects all first-hop contract types. Incompatible affects matching type only."
 * Schema has no contract type of its own; README "Assumptions" #1 records why it maps to Data + Event.
 * This table is the single place to flip that decision.
 */
export const FIRST_HOP_CONTRACTS: Record<ChangeType, readonly ContractType[]> = {
  Unavailable: CONTRACT_TYPES,
  'API incompatible': ['API'],
  'Data incompatible': ['Data'],
  'Event incompatible': ['Event'],
  'Auth incompatible': ['Auth'],
  'Schema incompatible': ['Data', 'Event'],
};

export function exposesAtFirstHop(changeType: ChangeType, contract: ContractType): boolean {
  return FIRST_HOP_CONTRACTS[changeType].includes(contract);
}

/**
 * R4: "Hard confirmed/observed = High; Unknown or Inferred = Uncertain; Soft confirmed/observed = Degraded."
 * Unknown strength or Inferred evidence wins over strength, so it is checked first.
 */
export function edgeRisk(edge: Pick<Dependency, 'strength' | 'evidence'>): Risk {
  if (edge.strength === 'Unknown' || edge.evidence === 'Inferred') return 'Uncertain';
  return edge.strength === 'Hard' ? 'High' : 'Degraded';
}

export function edgeRiskReason(edge: Dependency): string {
  const risk = edgeRisk(edge);
  if (edge.strength === 'Unknown') return `R4: ${edge.id} strength Unknown → ${risk}`;
  if (edge.evidence === 'Inferred') return `R4: ${edge.id} evidence Inferred → ${risk}`;
  return `R4: ${edge.id} ${edge.strength} + ${edge.evidence} → ${risk}`;
}

/** R5 ordering, strongest first (decided: High > Degraded > Uncertain). Lower rank = stronger. */
export function riskRank(risk: Risk): number {
  return RISKS.indexOf(risk);
}

/** R5 "weakest link": a path is only as strong as its weakest edge. */
export function weakest(a: Risk, b: Risk): Risk {
  return riskRank(a) >= riskRank(b) ? a : b;
}

/** R5 "root High": every path starts at High before its edges weaken it. */
export const ROOT_RISK: Risk = 'High';
