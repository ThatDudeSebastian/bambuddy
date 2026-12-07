import type {
  MaterialEnclosureLevel,
  MaterialFumesLevel,
  MaterialMoistureLevel,
  MaterialProperties,
  MaterialPropertyCatalogEntry,
  MaterialRatingLevel,
} from '../api/client';

function norm(value: string | null | undefined): string {
  if (!value) return '';
  return value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

const SUBTYPE_ALIASES: Record<string, string> = {
  'pla+': 'pla+',
  'pla plus': 'pla+',
  tough: 'pla+',
  'tough+': 'pla+',
  pro: 'pla+',
  'epla lite': 'epla lite',
  'pla lite': 'epla lite',
  'silk+': 'silk',
  'dual color': 'silk',
  'tri color': 'silk',
  'high flow': 'hf',
  hf: 'hf',
  basic: 'basic',
  matte: 'matte',
};

const MATERIAL_ALIASES: Record<string, string> = {
  'pla+': 'pla',
  'pla plus': 'pla',
  epla: 'pla',
  'petg hf': 'petg',
  pctg: 'petg',
  pa6: 'pa',
  pa12: 'pa',
  nylon: 'pa',
  'pa6 cf': 'pa cf',
  'pa12 cf': 'pa cf',
  'paht cf': 'pa cf',
  'ppa cf': 'pa cf',
  'abs+': 'abs',
  'abs gf': 'abs',
  'tpu 95a': 'tpu',
  'tpu for ams': 'tpu',
};

export interface ClientResolvedMaterialProperties {
  matchedKey: string | null;
  matchedLabel: string | null;
  defaults: MaterialProperties;
  overrides: MaterialProperties;
  resolved: MaterialProperties;
  overriddenFields: Set<keyof MaterialProperties>;
}

export function matchCatalogEntry(
  entries: MaterialPropertyCatalogEntry[],
  material: string | null | undefined,
  subtype?: string | null,
  brand?: string | null,
): MaterialPropertyCatalogEntry | null {
  const matRaw = norm(material);
  let subRaw = norm(subtype);
  const brandRaw = norm(brand);
  if (!matRaw) return null;

  if ((matRaw === 'pla+' || matRaw === 'pla plus') && !subRaw) {
    subRaw = 'pla+';
  } else if (matRaw === 'petg hf' && !subRaw) {
    subRaw = 'hf';
  }

  const matCanon = MATERIAL_ALIASES[matRaw] ?? matRaw;
  const subCanon = SUBTYPE_ALIASES[subRaw] ?? subRaw;

  if (brandRaw && subCanon) {
    const exact = entries.find(
      (e) => norm(e.brand) === brandRaw && norm(e.material) === matCanon && norm(e.subtype) === subCanon,
    );
    if (exact) return exact;
  }

  if (subCanon) {
    const subMatch = entries.find((e) => norm(e.material) === matCanon && norm(e.subtype) === subCanon);
    if (subMatch) return subMatch;
  }

  const rawMat = entries.find((e) => norm(e.material) === matRaw && e.subtype === null);
  if (rawMat) return rawMat;

  const canonMat = entries.find((e) => norm(e.material) === matCanon && e.subtype === null);
  return canonMat ?? null;
}

export function cleanMaterialPropertyOverrides(
  overrides: MaterialProperties | null | undefined,
): MaterialProperties {
  if (!overrides) return {};
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(overrides)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (!trimmed) continue;
      cleaned[k] = trimmed;
    } else if (typeof v === 'number') {
      if (Number.isNaN(v)) continue;
      cleaned[k] = v;
    } else {
      cleaned[k] = v;
    }
  }
  return cleaned as MaterialProperties;
}

export function resolveClientMaterialProperties(
  entries: MaterialPropertyCatalogEntry[],
  material: string | null | undefined,
  subtype?: string | null,
  brand?: string | null,
  overrides?: MaterialProperties | null,
): ClientResolvedMaterialProperties {
  const matched = matchCatalogEntry(entries, material, subtype, brand);
  const defaults: MaterialProperties = matched?.properties ?? {};
  const cleanOverrides = cleanMaterialPropertyOverrides(overrides);
  const resolved: MaterialProperties = { ...defaults, ...cleanOverrides };
  const overriddenFields = new Set(Object.keys(cleanOverrides) as (keyof MaterialProperties)[]);

  return {
    matchedKey: matched?.key ?? null,
    matchedLabel: matched?.label ?? null,
    defaults,
    overrides: cleanOverrides,
    resolved,
    overriddenFields,
  };
}

export function formatShrinkage(min?: number | null, max?: number | null): string {
  if (min == null && max == null) return '—';
  if (min != null && max != null && min !== max) return `${min}–${max}%`;
  return `${min ?? max}%`;
}

export function formatDrying(temp?: number | null, hours?: number | null, mandatory?: boolean | null): string {
  if (temp == null && hours == null) return '—';
  const base = temp != null && hours != null ? `${temp} °C / ${hours} h` : temp != null ? `${temp} °C` : `${hours} h`;
  return mandatory ? `${base} *` : base;
}

export function ratingBadgeClass(rating?: MaterialRatingLevel | null): string {
  switch (rating) {
    case 'excellent':
      return 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'very_good':
      return 'bg-green-500/20 text-green-700 dark:text-green-300 border-green-500/30';
    case 'good':
      return 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/30';
    case 'fair':
    case 'moderate':
      return 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'low':
    case 'poor':
      return 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/30';
    default:
      return 'bg-bambu-dark-tertiary text-bambu-gray border-bambu-dark-tertiary';
  }
}

export function fumesBadgeClass(level?: MaterialFumesLevel | null): string {
  switch (level) {
    case 'minimal':
      return 'bg-green-500/20 text-green-700 dark:text-green-300 border-green-500/30';
    case 'moderate':
      return 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'high':
      return 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/30';
    default:
      return 'bg-bambu-dark-tertiary text-bambu-gray border-bambu-dark-tertiary';
  }
}

export function moistureBadgeClass(level?: MaterialMoistureLevel | null): string {
  switch (level) {
    case 'low':
    case 'low_medium':
      return 'bg-green-500/20 text-green-700 dark:text-green-300 border-green-500/30';
    case 'medium':
      return 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'high':
    case 'very_high':
      return 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/30';
    default:
      return 'bg-bambu-dark-tertiary text-bambu-gray border-bambu-dark-tertiary';
  }
}

export function formatRatingLabel(value?: string | null): string {
  if (!value) return '—';
  return value
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const RATING_OPTIONS: MaterialRatingLevel[] = [
  'poor',
  'low',
  'fair',
  'moderate',
  'good',
  'very_good',
  'excellent',
];

export const MOISTURE_OPTIONS: MaterialMoistureLevel[] = [
  'low',
  'low_medium',
  'medium',
  'high',
  'very_high',
];

export const ENCLOSURE_OPTIONS: MaterialEnclosureLevel[] = [
  'open',
  'optional',
  'recommended',
  'required',
];

export const FUMES_OPTIONS: MaterialFumesLevel[] = ['minimal', 'moderate', 'high'];

export function uvRank(rating?: MaterialRatingLevel | null): number {
  switch (rating) {
    case 'poor':
      return 1;
    case 'low':
      return 2;
    case 'fair':
      return 3;
    case 'moderate':
      return 4;
    case 'good':
      return 4;
    case 'very_good':
      return 5;
    case 'excellent':
      return 6;
    default:
      return 0;
  }
}

export type AshbyAxisKey =
  | 'hdt'
  | 'creep'
  | 'maxTemp'
  | 'tensile'
  | 'modulus'
  | 'impact'
  | 'elongation'
  | 'density'
  | 'shrinkage'
  | 'flow'
  | 'specificStrength'
  | 'costPerKg'
  | 'costPer100Cm3';

export interface AshbyAxisDef {
  key: AshbyAxisKey;
  labelKey: string;
  unit: string;
  higherIsBetter: boolean;
  extract: (p: MaterialProperties, costPerKg: number | null) => number | null;
}

export const ASHBY_AXES: AshbyAxisDef[] = [
  { key: 'hdt', labelKey: 'inventory.materialProperties.hdt', unit: '°C', higherIsBetter: true, extract: (p) => p.hdt_045_mpa_c ?? null },
  { key: 'creep', labelKey: 'inventory.materialProperties.creepOnset', unit: '°C', higherIsBetter: true, extract: (p) => p.creep_onset_c ?? null },
  { key: 'maxTemp', labelKey: 'inventory.materialProperties.maxContinuous', unit: '°C', higherIsBetter: true, extract: (p) => p.max_continuous_temp_c ?? null },
  { key: 'tensile', labelKey: 'inventory.materialProperties.tensile', unit: 'MPa', higherIsBetter: true, extract: (p) => p.tensile_strength_mpa ?? null },
  { key: 'modulus', labelKey: 'inventory.materialProperties.stiffness', unit: 'MPa', higherIsBetter: true, extract: (p) => p.flexural_modulus_mpa ?? null },
  { key: 'impact', labelKey: 'inventory.materialProperties.impactCharpy', unit: 'kJ/m²', higherIsBetter: true, extract: (p) => p.impact_charpy_kj_m2 ?? null },
  { key: 'elongation', labelKey: 'inventory.materialProperties.elongation', unit: '%', higherIsBetter: true, extract: (p) => p.elongation_at_break_pct ?? null },
  { key: 'flow', labelKey: 'inventory.materialProperties.maxFlow', unit: 'mm³/s', higherIsBetter: true, extract: (p) => p.max_volumetric_flow_mm3_s ?? null },
  {
    key: 'specificStrength',
    labelKey: 'inventory.materialProperties.specificStrength',
    unit: 'MPa/(g/cm³)',
    higherIsBetter: true,
    extract: (p) =>
      p.tensile_strength_mpa != null && p.density_g_cm3
        ? Math.round((p.tensile_strength_mpa / p.density_g_cm3) * 10) / 10
        : null,
  },
  { key: 'density', labelKey: 'inventory.materialProperties.density', unit: 'g/cm³', higherIsBetter: false, extract: (p) => p.density_g_cm3 ?? null },
  { key: 'shrinkage', labelKey: 'inventory.materialProperties.shrinkage', unit: '%', higherIsBetter: false, extract: (p) => p.shrinkage_pct_max ?? p.shrinkage_pct_min ?? null },
  { key: 'costPerKg', labelKey: 'inventory.materialProperties.costPerKg', unit: '/kg', higherIsBetter: false, extract: (_p, cost) => (cost != null && cost > 0 ? Math.round(cost * 100) / 100 : null) },
  {
    key: 'costPer100Cm3',
    labelKey: 'inventory.materialProperties.costPer100Cm3',
    unit: '/100cm³',
    higherIsBetter: false,
    extract: (p, cost) =>
      cost != null && cost > 0 && p.density_g_cm3
        ? Math.round(((100 * p.density_g_cm3) / 1000) * cost * 100) / 100
        : null,
  },
];

/**
 * Orthotropic Tsai-Hill effective tensile strength sigma(theta) at build angle
 * `angleDeg` relative to the print bed (0 deg = load along XY layers, 90 deg =
 * load perpendicular across Z layer boundaries). Uses tau_XZ = sigma_Z for a
 * monotonic, physically grounded FDM laminate envelope.
 */
export function anisotropicStrengthAtAngle(
  sigmaXyMpa: number | null | undefined,
  zStrengthRatio: number | null | undefined,
  angleDeg: number,
): number | null {
  if (sigmaXyMpa == null || sigmaXyMpa <= 0) return null;
  const k = zStrengthRatio != null && zStrengthRatio > 0 ? zStrengthRatio : 0.6;
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const c2 = c * c;
  const s2 = s * s;
  const invK2 = 1 / (k * k);
  const denom = c2 * c2 + (invK2 - 1) * s2 * c2 + s2 * s2 * invK2;
  if (denom <= 0) return null;
  return Math.round((sigmaXyMpa / Math.sqrt(denom)) * 10) / 10;
}

export type DryingStatusLevel = 'fresh' | 'recommended' | 'required' | 'ok';

export interface DryingStatus {
  status: DryingStatusLevel;
  daysSinceDried: number | null;
}

export function evaluateDryingStatus(
  spool: { last_dried_at?: string | null; storage_location?: string | null } | null,
  props: MaterialProperties,
  nowMs: number = Date.now(),
): DryingStatus {
  if (!spool) return { status: 'ok', daysSinceDried: null };
  const inDrybox = (spool.storage_location ?? '').toLowerCase().includes('dry');
  let daysSinceDried: number | null = null;
  if (spool.last_dried_at) {
    const ts = Date.parse(spool.last_dried_at.endsWith('Z') ? spool.last_dried_at : `${spool.last_dried_at}Z`);
    if (Number.isFinite(ts)) {
      daysSinceDried = Math.max(0, Math.floor((nowMs - ts) / (1000 * 60 * 60 * 24)));
    }
  }

  const sens = props.moisture_sensitivity;
  const mandatory = props.drying_mandatory === true;

  if (mandatory || sens === 'very_high') {
    const limit = inDrybox ? 21 : 7;
    if (daysSinceDried === null || daysSinceDried > limit) {
      return { status: 'required', daysSinceDried };
    }
    return { status: 'fresh', daysSinceDried };
  }

  if (sens === 'high') {
    const limit = inDrybox ? 45 : 14;
    if (daysSinceDried === null || daysSinceDried > limit) {
      return { status: 'recommended', daysSinceDried };
    }
    return { status: 'fresh', daysSinceDried };
  }

  if (sens === 'medium') {
    const limit = inDrybox ? 90 : 45;
    if (daysSinceDried !== null && daysSinceDried <= limit) {
      return { status: 'fresh', daysSinceDried };
    }
    return { status: 'ok', daysSinceDried };
  }

  return { status: daysSinceDried !== null ? 'fresh' : 'ok', daysSinceDried };
}

export interface SupportInterfaceMatch {
  interfaceMaterial: string;
  inStockSpools: { id: number; label: string; remainingG: number; slotLabel?: string }[];
  tip?: string;
}

export function matchSupportInterfaces<
  TSpool extends {
    id: number;
    material: string;
    subtype?: string | null;
    brand?: string | null;
    color_name?: string | null;
    label_weight: number;
    weight_used: number;
    archived_at?: string | null;
  },
>(
  bodyMaterial: string,
  interfaces: string[] | null | undefined,
  allSpools: TSpool[],
  slotLabelForSpool?: (spoolId: number) => string | undefined,
): SupportInterfaceMatch[] {
  if (!interfaces || interfaces.length === 0) return [];
  const bodyNorm = norm(bodyMaterial);
  const activeStock = allSpools.filter((s) => !s.archived_at && s.label_weight - s.weight_used > 0);

  return interfaces.map((iface) => {
    const ifaceNorm = norm(iface);
    const matching = activeStock
      .filter((s) => {
        const sMat = norm(s.material);
        const sSub = norm(s.subtype);
        if (ifaceNorm === 'pla') return sMat === 'pla' && !sSub.includes('cf');
        if (ifaceNorm === 'petg') return sMat === 'petg' && !sSub.includes('cf');
        return sMat === ifaceNorm || `${sMat} ${sSub}`.includes(ifaceNorm);
      })
      .map((s) => ({
        id: s.id,
        label: `${s.brand && s.brand.toLowerCase() !== 'unbekannt' ? `${s.brand} ` : ''}${s.material}${s.subtype ? ` ${s.subtype}` : ''} ${s.color_name ?? ''}`.trim(),
        remainingG: Math.round(Math.max(0, s.label_weight - s.weight_used)),
        slotLabel: slotLabelForSpool?.(s.id),
      }));

    let tip: string | undefined;
    if ((bodyNorm.startsWith('pla') && ifaceNorm === 'petg') || (bodyNorm.startsWith('petg') && ifaceNorm === 'pla')) {
      tip = 'Z-dist 0 mm, 3 interface layers, flush ≥700 mm³, bed 60 °C';
    } else if ((bodyNorm.startsWith('abs') || bodyNorm.startsWith('asa')) && ifaceNorm === 'hips') {
      tip = 'Breakaway or dissolve in D-Limonene; bed 100 °C';
    }

    return {
      interfaceMaterial: iface,
      inStockSpools: matching,
      tip,
    };
  });
}
