// Every clinical code hardcoded in the application, for verification against the official code
// systems (scripts/verify-codes.ts). Add new hardcoded codes here.
import { HCBS_SERVICES, CM_SYSTEMS } from './casemgmt/constants';
import {
  ALLERGENS, CPT_CODES, DOCUMENT_TYPES, LAB_PROCEDURE_CATEGORY, LAB_TESTS, MEDICATIONS, NO_KNOWN_ALLERGY, PROBLEMS, REACTIONS, VACCINES,
  type CatalogItem,
} from './catalog';
import { ADDENDUM_LOINC, NOTE_LOINC, SYSTEMS } from './constants';
import { BP_PANEL, VITALS } from './vitals';

export interface InventoryCode {
  readonly system: string;
  readonly code: string;
  readonly display: string;
  readonly source: string;
}

function collect(): InventoryCode[] {
  const out: InventoryCode[] = [];
  const add = (system: string, code: string, display: string, source: string) => out.push({ system, code, display, source });
  const fromCatalog = (items: readonly CatalogItem[], source: string) =>
    items.forEach((i) => {
      add(i.system, i.code, i.display, source);
      if (i.alt) add(i.alt.system, i.alt.code, i.display, `${source} (secondary coding)`);
    });

  fromCatalog(PROBLEMS, 'catalog.PROBLEMS');
  fromCatalog(MEDICATIONS, 'catalog.MEDICATIONS');
  fromCatalog(ALLERGENS, 'catalog.ALLERGENS');
  fromCatalog([NO_KNOWN_ALLERGY], 'catalog.NO_KNOWN_ALLERGY');
  fromCatalog(REACTIONS, 'catalog.REACTIONS');
  fromCatalog(VACCINES, 'catalog.VACCINES');
  fromCatalog(DOCUMENT_TYPES, 'catalog.DOCUMENT_TYPES');
  fromCatalog([LAB_PROCEDURE_CATEGORY], 'catalog.LAB_PROCEDURE_CATEGORY');
  for (const t of LAB_TESTS) {
    add(t.system, t.code, t.display, 'catalog.LAB_TESTS');
    t.analytes.forEach((a) => add(SYSTEMS.LOINC, a.code, a.display, `catalog.LAB_TESTS ${t.code} analyte`));
  }
  CPT_CODES.forEach((c) => add(SYSTEMS.CPT, c.code, c.display, 'catalog.CPT_CODES'));
  add(SYSTEMS.LOINC, BP_PANEL.code, BP_PANEL.display, 'vitals.BP_PANEL');
  Object.values(VITALS).forEach((v) => add(SYSTEMS.LOINC, v.loinc, v.display, `vitals.${v.key}`));
  add(SYSTEMS.LOINC, NOTE_LOINC.code, NOTE_LOINC.display, 'constants.NOTE_LOINC');
  add(SYSTEMS.LOINC, ADDENDUM_LOINC.code, ADDENDUM_LOINC.display, 'constants.ADDENDUM_LOINC');
  HCBS_SERVICES.forEach((s) => add(CM_SYSTEMS.HCPCS, s.code, s.display, 'casemgmt.HCBS_SERVICES'));

  return out;
}

/** One row per system|code, listing every place that uses it. */
export function listClinicalCodes(): InventoryCode[] {
  const merged = new Map<string, InventoryCode>();
  for (const c of collect()) {
    const key = `${c.system}|${c.code}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, source: `${prev.source}; ${c.source}` } : c);
  }
  return [...merged.values()];
}

/** Codes used with more than one display text: usually one code pasted onto two concepts. */
export function findDisplayConflicts(): { key: string; displays: string[] }[] {
  const byKey = new Map<string, Set<string>>();
  for (const c of collect()) {
    const key = `${c.system}|${c.code}`;
    byKey.set(key, (byKey.get(key) ?? new Set()).add(c.display.trim().toLowerCase()));
  }
  return [...byKey.entries()].filter(([, d]) => d.size > 1).map(([key, d]) => ({ key, displays: [...d] }));
}
