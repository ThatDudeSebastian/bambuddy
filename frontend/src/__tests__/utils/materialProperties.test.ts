import { describe, it, expect } from 'vitest';
import {
  ASHBY_AXES,
  anisotropicStrengthAtAngle,
  cleanMaterialPropertyOverrides,
  evaluateDryingStatus,
  formatDrying,
  formatShrinkage,
  matchSupportInterfaces,
  resolveClientMaterialProperties,
} from '../../utils/materialProperties';
import type { MaterialPropertyCatalogEntry } from '../../api/client';

const SAMPLE_CATALOG: MaterialPropertyCatalogEntry[] = [
  {
    key: 'pla',
    material: 'PLA',
    subtype: null,
    brand: null,
    label: 'PLA (Standard)',
    properties: { hdt_045_mpa_c: 55, tensile_strength_mpa: 50, density_g_cm3: 1.24, uv_resistance: 'low' },
  },
  {
    key: 'pla:matte',
    material: 'PLA',
    subtype: 'Matte',
    brand: null,
    label: 'PLA Matte',
    properties: { hdt_045_mpa_c: 55, tensile_strength_mpa: 32, density_g_cm3: 1.32, uv_resistance: 'low' },
  },
  {
    key: 'petg:hf',
    material: 'PETG',
    subtype: 'HF',
    brand: null,
    label: 'PETG HF',
    properties: { hdt_045_mpa_c: 69, tensile_strength_mpa: 34, drying_temp_c: 65, drying_hours: 8, drying_mandatory: true },
  },
  {
    key: 'asa',
    material: 'ASA',
    subtype: null,
    brand: null,
    label: 'ASA',
    properties: { hdt_045_mpa_c: 100, tensile_strength_mpa: 43, uv_resistance: 'excellent', fumes_level: 'high' },
  },
];

describe('materialProperties utils', () => {
  it('resolves subtype defaults before base material', () => {
    const res = resolveClientMaterialProperties(SAMPLE_CATALOG, 'PLA', 'Matte', 'Bambu Lab');
    expect(res.matchedKey).toBe('pla:matte');
    expect(res.resolved.density_g_cm3).toBe(1.32);
    expect(res.resolved.tensile_strength_mpa).toBe(32);
    expect(res.overriddenFields.size).toBe(0);
  });

  it('merges sparse overrides cleanly on top of defaults', () => {
    const res = resolveClientMaterialProperties(SAMPLE_CATALOG, 'ASA', 'Basic', 'Generic', {
      hdt_045_mpa_c: 104,
      best_for: 'Radiator TRV adapters',
    });
    expect(res.matchedKey).toBe('asa');
    expect(res.defaults.hdt_045_mpa_c).toBe(100);
    expect(res.resolved.hdt_045_mpa_c).toBe(104);
    expect(res.resolved.uv_resistance).toBe('excellent');
    expect(res.overriddenFields.has('hdt_045_mpa_c')).toBe(true);
    expect(res.overriddenFields.has('best_for')).toBe(true);
  });

  it('strips empty strings and null values from overrides', () => {
    expect(cleanMaterialPropertyOverrides({ best_for: '  ', hdt_045_mpa_c: null, tensile_strength_mpa: 42 })).toEqual({
      tensile_strength_mpa: 42,
    });
  });

  it('formats shrinkage and mandatory drying strings', () => {
    expect(formatShrinkage(0.5, 0.7)).toBe('0.5–0.7%');
    expect(formatShrinkage(0.2, 0.2)).toBe('0.2%');
    expect(formatDrying(65, 8, true)).toBe('65 °C / 8 h *');
    expect(formatDrying(50, 6, false)).toBe('50 °C / 6 h');
  });

  it('flags drying required for undried mandatory/very-high moisture filaments', () => {
    const res = evaluateDryingStatus(
      { last_dried_at: null, storage_location: 'Karton' },
      { drying_mandatory: true, moisture_sensitivity: 'very_high' },
    );
    expect(res.status).toBe('required');

    const fresh = evaluateDryingStatus(
      { last_dried_at: new Date().toISOString(), storage_location: 'Drybox' },
      { drying_mandatory: true, moisture_sensitivity: 'very_high' },
    );
    expect(fresh.status).toBe('fresh');
  });

  it('matches in-stock support interface spools and exposes Ashby cost/specific-strength axes', () => {
    const matches = matchSupportInterfaces(
      'PLA',
      ['PETG', 'PVA'],
      [
        { id: 7, material: 'PETG', subtype: 'HF', brand: 'Bambu Lab', color_name: 'Gray', label_weight: 1000, weight_used: 0 },
      ],
      (id) => (id === 7 ? 'A2' : undefined),
    );
    expect(matches[0].interfaceMaterial).toBe('PETG');
    expect(matches[0].inStockSpools).toHaveLength(1);
    expect(matches[0].inStockSpools[0].slotLabel).toBe('A2');
    expect(matches[0].tip).toContain('700');
    expect(matches[1].inStockSpools).toHaveLength(0);

    const specAxis = ASHBY_AXES.find((a) => a.key === 'specificStrength')!;
    expect(specAxis.extract({ tensile_strength_mpa: 43, density_g_cm3: 1.07 }, null)).toBe(40.2);
    const cost100 = ASHBY_AXES.find((a) => a.key === 'costPer100Cm3')!;
    expect(cost100.extract({ density_g_cm3: 1.07 }, 27.99)).toBe(2.99);

    // Anisotropic strength envelope: 0 deg = XY, 90 deg = k_Z * XY, monotonic in between
    expect(anisotropicStrengthAtAngle(50, 0.6, 0)).toBe(50);
    expect(anisotropicStrengthAtAngle(50, 0.6, 90)).toBe(30);
    const s45 = anisotropicStrengthAtAngle(50, 0.6, 45)!;
    expect(s45).toBeGreaterThan(30);
    expect(s45).toBeLessThan(50);
  });
});
