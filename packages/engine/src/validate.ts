import type { Dataset } from './model.js';

/**
 * Referential checks Zod cannot express per row: unique ids, and every edge, observation
 * and change pointing at a known component. Returns readable messages; empty means valid.
 */
export function findDatasetProblems(dataset: Dataset): string[] {
  const problems: string[] = [];
  const componentIds = new Set<string>();

  for (const component of dataset.components) {
    if (componentIds.has(component.id)) problems.push(`Components: duplicate id ${component.id}`);
    componentIds.add(component.id);
  }

  const checkUnique = (sheet: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`${sheet}: duplicate id ${id}`);
      seen.add(id);
    }
  };
  checkUnique(
    'Dependencies',
    dataset.dependencies.map((d) => d.id),
  );
  checkUnique(
    'Telemetry',
    dataset.telemetry.map((t) => t.id),
  );
  checkUnique(
    'Changes',
    dataset.changes.map((c) => c.id),
  );

  const checkKnown = (where: string, id: string) => {
    if (!componentIds.has(id)) problems.push(`${where}: unknown component ${id}`);
  };
  for (const d of dataset.dependencies) {
    checkKnown(`Dependencies ${d.id} consumer_id`, d.consumerId);
    checkKnown(`Dependencies ${d.id} provider_id`, d.providerId);
  }
  for (const t of dataset.telemetry) {
    checkKnown(`Telemetry ${t.id} consumer_id`, t.consumerId);
    checkKnown(`Telemetry ${t.id} provider_id`, t.providerId);
  }
  for (const c of dataset.changes) checkKnown(`Changes ${c.id} component_id`, c.componentId);

  return problems;
}
