import { findDisplayConflicts, listClinicalCodes } from './codeInventory';

describe('clinical code inventory', () => {
  const codes = listClinicalCodes();
  test('covers every hardcoded code source', () => {
    const sources = codes.map((c) => c.source).join(';');
    for (const s of ['PROBLEMS', 'MEDICATIONS', 'ALLERGENS', 'NO_KNOWN_ALLERGY', 'REACTIONS', 'VACCINES', 'DOCUMENT_TYPES', 'LAB_PROCEDURE_CATEGORY', 'LAB_TESTS', 'CPT_CODES', 'vitals.', 'NOTE_LOINC', 'ADDENDUM_LOINC', 'HCBS_SERVICES']) {
      expect(sources).toContain(s);
    }
    expect(codes.length).toBeGreaterThan(150);
  });
  test('every entry has a system URL, a code and a display', () => {
    for (const c of codes) {
      expect(c.system).toMatch(/^(https?:\/\/|urn:)/);
      expect(c.code.trim()).not.toBe('');
      expect(c.display.trim()).not.toBe('');
    }
  });
  test('no code is used with two different display texts', () => {
    // Reviewed: same concept, different wording (a panel vs its single analyte, ICD-style
    // "unspecified" on the SNOMED secondary coding). Anything new here needs a human look.
    const sameConcept = new Set(['http://snomed.info/sct|25064002', 'http://loinc.org|1989-3', 'http://loinc.org|94500-6']);
    expect(findDisplayConflicts().filter((c) => !sameConcept.has(c.key))).toEqual([]);
  });
});
