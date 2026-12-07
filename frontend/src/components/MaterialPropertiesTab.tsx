import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  BarChart,
  Bar,
  Legend,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  LineChart,
  Line,
} from 'recharts';
import {
  Search,
  ChevronDown,
  ChevronRight,
  ArrowUpDown,
  Pencil,
  Flame,
  Sun,
  Wind,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  Sparkles,
  Scale,
  Droplets,
  ShieldAlert,
  Cpu,
  Layers,
  Gauge,
  X,
  FlaskConical,
  Ruler,
} from 'lucide-react';
import type { InventorySpool, MaterialProperties, MaterialPropertyCatalogEntry } from '../api/client';
import { FilamentSwatch } from './FilamentSwatch';
import { DesignGuidelinesPanel } from './DesignGuidelinesPanel';
import { formatAssignmentSlotLabel } from '../utils/amsHelpers';
import { shownCostPerKg } from '../utils/spoolCost';
import {
  ASHBY_AXES,
  type AshbyAxisKey,
  type DryingStatus,
  type SupportInterfaceMatch,
  anisotropicStrengthAtAngle,
  evaluateDryingStatus,
  formatDrying,
  formatRatingLabel,
  formatShrinkage,
  fumesBadgeClass,
  matchSupportInterfaces,
  moistureBadgeClass,
  ratingBadgeClass,
  resolveClientMaterialProperties,
  uvRank,
} from '../utils/materialProperties';

export interface MaterialTabAssignment {
  printer_id: number;
  printer_name: string | null;
  ams_id: number;
  tray_id: number;
  ams_label: string | null;
  printer_model?: string | null;
}

interface MaterialPropertiesTabProps {
  spools: InventorySpool[];
  catalog: MaterialPropertyCatalogEntry[];
  assignmentMap?: Record<number, MaterialTabAssignment>;
  currencySymbol?: string;
  onEditSpoolProperties?: (spool: InventorySpool) => void;
}

type SortField = 'match' | 'material' | 'hdt' | 'tensile' | 'modulus' | 'impact' | 'flow' | 'density' | 'partCost' | 'remaining';

interface MaterialRow {
  key: string;
  label: string;
  shortLabel: string;
  isCatalogOnly: boolean;
  spool: InventorySpool | null;
  groupedSpools: InventorySpool[];
  totalRemainingG: number;
  maxSingleSpoolG: number;
  loadedSlots: string[];
  costPerKg: number | null;
  resolved: MaterialProperties;
  matchedLabel: string | null;
  hasOverrides: boolean;
  swatchColor: string;
  dryingStatus: DryingStatus;
  partWeightG: number | null;
  partCost: number | null;
  supportMatches: SupportInterfaceMatch[];
  passes: boolean;
  failReasons: string[];
}

const CHART_PALETTE = [
  '#00ae42',
  '#38bdf8',
  '#f97316',
  '#a855f7',
  '#eab308',
  '#ec4899',
  '#14b8a6',
  '#ef4444',
];

function rgbaToPlotColor(rgba: string | null | undefined, idx: number): string {
  if (rgba && /^[0-9A-Fa-f]{6,8}$/.test(rgba)) {
    const hex = `#${rgba.slice(0, 6)}`;
    const r = parseInt(rgba.slice(0, 2), 16);
    const g = parseInt(rgba.slice(2, 4), 16);
    const b = parseInt(rgba.slice(4, 6), 16);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum > 45 && lum < 235) return hex;
  }
  return CHART_PALETTE[idx % CHART_PALETTE.length];
}

function clamp100(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function printEaseScore(p: MaterialProperties): number {
  let score = 95;
  const shrink = p.shrinkage_pct_max ?? p.shrinkage_pct_min ?? 0.3;
  score -= Math.max(0, (shrink - 0.2) * 55);
  if (p.enclosure_required === 'required') score -= 18;
  else if (p.enclosure_required === 'recommended') score -= 10;
  if (p.drying_mandatory) score -= 10;
  if (p.fumes_level === 'high') score -= 12;
  if (p.ams_compatible === false) score -= 10;
  return clamp100(score);
}

interface JobPreset {
  id: string;
  minHdt: number;
  minTensile: number;
  minImpact: number;
  uv: 'any' | 'good' | 'excellent';
  minimalFumes: boolean;
}

const JOB_PRESETS: JobPreset[] = [
  { id: 'all', minHdt: 0, minTensile: 0, minImpact: 0, uv: 'any', minimalFumes: false },
  { id: 'hot', minHdt: 80, minTensile: 35, minImpact: 0, uv: 'any', minimalFumes: false },
  { id: 'outdoor', minHdt: 65, minTensile: 30, minImpact: 0, uv: 'good', minimalFumes: false },
  { id: 'strong', minHdt: 0, minTensile: 45, minImpact: 0, uv: 'any', minimalFumes: false },
  { id: 'tough', minHdt: 0, minTensile: 0, minImpact: 28, uv: 'any', minimalFumes: false },
  { id: 'indoor', minHdt: 0, minTensile: 0, minImpact: 0, uv: 'any', minimalFumes: true },
];

const ASHBY_AXIS_PRESETS: { id: string; x: AshbyAxisKey; y: AshbyAxisKey }[] = [
  { id: 'heatStrength', x: 'hdt', y: 'tensile' },
  { id: 'stiffImpact', x: 'modulus', y: 'impact' },
  { id: 'heatCost', x: 'costPer100Cm3', y: 'hdt' },
  { id: 'specificSpeed', x: 'flow', y: 'specificStrength' },
];

export function MaterialPropertiesTab({
  spools,
  catalog,
  assignmentMap = {},
  currencySymbol = '€',
  onEditSpoolProperties,
}: MaterialPropertiesTabProps) {
  const { t } = useTranslation();

  // Job requirements
  const [search, setSearch] = useState('');
  const [minHdt, setMinHdt] = useState<number>(0);
  const [minTensile, setMinTensile] = useState<number>(0);
  const [minImpact, setMinImpact] = useState<number>(0);
  const [uvFilter, setUvFilter] = useState<'any' | 'good' | 'excellent'>('any');
  const [minimalFumesOnly, setMinimalFumesOnly] = useState(false);
  const [amsOnly, setAmsOnly] = useState(false);
  const [nonAbrasiveOnly, setNonAbrasiveOnly] = useState(false);
  const [loadedOnly, setLoadedOnly] = useState(false);
  const [hideNonMatching, setHideNonMatching] = useState(false);

  // Job part size estimator (cm³ or reference PLA g @ 1.24 g/cm³)
  const [jobSizeMode, setJobSizeMode] = useState<'cm3' | 'g'>('g');
  const [jobSizeInput, setJobSizeInput] = useState<string>('');
  const jobVolumeCm3 = useMemo(() => {
    const val = Number(jobSizeInput);
    if (!Number.isFinite(val) || val <= 0) return null;
    return jobSizeMode === 'cm3' ? val : val / 1.24;
  }, [jobSizeInput, jobSizeMode]);

  // Inventory scope
  const [inStockOnly, setInStockOnly] = useState(true);
  const [groupByProduct, setGroupByProduct] = useState(true);
  const [includeCatalog, setIncludeCatalog] = useState(false);

  // Ashby selectable axes
  const [xAxisKey, setXAxisKey] = useState<AshbyAxisKey>('hdt');
  const [yAxisKey, setYAxisKey] = useState<AshbyAxisKey>('tensile');

  // Table, Radar, and Head-to-Head Pinning
  const [sortField, setSortField] = useState<SortField>('match');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selectedRadarKeys, setSelectedRadarKeys] = useState<string[] | null>(null);
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([]);
  const [subTab, setSubTab] = useState<'materials' | 'guidelines'>('materials');

  const hasJobRequirements =
    minHdt > 0 ||
    minTensile > 0 ||
    minImpact > 0 ||
    uvFilter !== 'any' ||
    minimalFumesOnly ||
    amsOnly ||
    nonAbrasiveOnly ||
    loadedOnly ||
    jobVolumeCm3 !== null;

  const applyPreset = (preset: JobPreset) => {
    setMinHdt(preset.minHdt);
    setMinTensile(preset.minTensile);
    setMinImpact(preset.minImpact);
    setUvFilter(preset.uv);
    setMinimalFumesOnly(preset.minimalFumes);
  };

  const slotLabelForSpool = (spoolId: number): string | undefined => {
    const a = assignmentMap[spoolId];
    if (!a) return undefined;
    return formatAssignmentSlotLabel(a);
  };

  const allRows = useMemo<MaterialRow[]>(() => {
    const active = spools.filter((s) => !s.archived_at);
    const enriched = active.map((spool) => {
      const remaining = Math.max(0, (spool.label_weight ?? 0) - (spool.weight_used ?? 0));
      const info = resolveClientMaterialProperties(
        catalog,
        spool.material,
        spool.subtype,
        spool.brand,
        spool.material_properties,
      );
      return { spool, remaining, info };
    });

    const stockFiltered = inStockOnly ? enriched.filter((e) => e.remaining > 0) : enriched;

    const rawRows: {
      key: string;
      label: string;
      shortLabel: string;
      isCatalogOnly: boolean;
      spool: InventorySpool | null;
      groupedSpools: InventorySpool[];
      totalRemainingG: number;
      maxSingleSpoolG: number;
      loadedSlots: string[];
      costPerKg: number | null;
      resolved: MaterialProperties;
      matchedLabel: string | null;
      hasOverrides: boolean;
    }[] = [];
    const ownedCatalogKeys = new Set<string>();

    if (groupByProduct) {
      const groups = new Map<string, typeof stockFiltered>();
      for (const item of stockFiltered) {
        if (item.info.matchedKey) ownedCatalogKeys.add(item.info.matchedKey);
        const hasOverrides = item.info.overriddenFields.size > 0;
        const gKey = hasOverrides
          ? `spool-${item.spool.id}`
          : `${(item.spool.brand ?? '').toLowerCase()}|${item.spool.material.toLowerCase()}|${(item.spool.subtype ?? '').toLowerCase()}`;
        const list = groups.get(gKey) ?? [];
        list.push(item);
        groups.set(gKey, list);
      }
      for (const [key, items] of groups.entries()) {
        const rep = items[0].spool;
        const brandPrefix = rep.brand && rep.brand.toLowerCase() !== 'unbekannt' ? `${rep.brand} ` : '';
        const label = `${brandPrefix}${rep.material}${rep.subtype ? ` ${rep.subtype}` : ''}`.trim();
        const shortLabel = `${rep.material}${rep.subtype ? ` ${rep.subtype}` : ''}`.trim();
        const slots = items
          .map((i) => slotLabelForSpool(i.spool.id))
          .filter((s): s is string => Boolean(s));
        const costs = items
          .map((i) => shownCostPerKg(i.spool).rate)
          .filter((c): c is number => c != null && c > 0);
        rawRows.push({
          key,
          label,
          shortLabel: shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel,
          isCatalogOnly: false,
          spool: rep,
          groupedSpools: items.map((i) => i.spool),
          totalRemainingG: items.reduce((sum, i) => sum + i.remaining, 0),
          maxSingleSpoolG: Math.max(...items.map((i) => i.remaining)),
          loadedSlots: Array.from(new Set(slots)),
          costPerKg: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
          resolved: items[0].info.resolved,
          matchedLabel: items[0].info.matchedLabel,
          hasOverrides: items[0].info.overriddenFields.size > 0,
        });
      }
    } else {
      for (const item of stockFiltered) {
        if (item.info.matchedKey) ownedCatalogKeys.add(item.info.matchedKey);
        const rep = item.spool;
        const brandPrefix = rep.brand && rep.brand.toLowerCase() !== 'unbekannt' ? `${rep.brand} ` : '';
        const label = `${brandPrefix}${rep.material}${rep.subtype ? ` ${rep.subtype}` : ''} (${rep.color_name || '—'})`.trim();
        const shortLabel = `${rep.material}${rep.subtype ? ` ${rep.subtype}` : ''} ${rep.color_name ?? ''}`.trim();
        const slot = slotLabelForSpool(rep.id);
        const cost = shownCostPerKg(rep).rate;
        rawRows.push({
          key: `spool-${rep.id}`,
          label,
          shortLabel: shortLabel.length > 18 ? `${shortLabel.slice(0, 17)}…` : shortLabel,
          isCatalogOnly: false,
          spool: rep,
          groupedSpools: [rep],
          totalRemainingG: item.remaining,
          maxSingleSpoolG: item.remaining,
          loadedSlots: slot ? [slot] : [],
          costPerKg: cost != null && cost > 0 ? cost : null,
          resolved: item.info.resolved,
          matchedLabel: item.info.matchedLabel,
          hasOverrides: item.info.overriddenFields.size > 0,
        });
      }
    }

    if (includeCatalog) {
      for (const entry of catalog) {
        if (ownedCatalogKeys.has(entry.key)) continue;
        rawRows.push({
          key: `catalog-${entry.key}`,
          label: entry.label,
          shortLabel: entry.label.length > 18 ? `${entry.label.slice(0, 17)}…` : entry.label,
          isCatalogOnly: true,
          spool: null,
          groupedSpools: [],
          totalRemainingG: 0,
          maxSingleSpoolG: 0,
          loadedSlots: [],
          costPerKg: null,
          resolved: entry.properties,
          matchedLabel: entry.label,
          hasOverrides: false,
        });
      }
    }

    return rawRows.map((row, idx) => {
      const p = row.resolved;
      const failReasons: string[] = [];
      if (minHdt > 0 && (p.hdt_045_mpa_c ?? -999) < minHdt) {
        failReasons.push(`HDT ${p.hdt_045_mpa_c ?? '?'}°C < ${minHdt}°C`);
      }
      if (minTensile > 0 && (p.tensile_strength_mpa ?? -999) < minTensile) {
        failReasons.push(`${p.tensile_strength_mpa ?? '?'} < ${minTensile} MPa`);
      }
      if (minImpact > 0 && (p.impact_charpy_kj_m2 ?? -999) < minImpact) {
        failReasons.push(`${p.impact_charpy_kj_m2 ?? '?'} < ${minImpact} kJ/m²`);
      }
      if (uvFilter === 'good' && uvRank(p.uv_resistance) < 4) {
        failReasons.push(`UV ${formatRatingLabel(p.uv_resistance)}`);
      }
      if (uvFilter === 'excellent' && uvRank(p.uv_resistance) < 6) {
        failReasons.push(`UV ${formatRatingLabel(p.uv_resistance)}`);
      }
      if (minimalFumesOnly && p.fumes_level !== 'minimal') {
        failReasons.push(`${t('inventory.materialProperties.fumes')}: ${formatRatingLabel(p.fumes_level)}`);
      }
      if (amsOnly && p.ams_compatible === false) {
        failReasons.push(t('inventory.materialProperties.externalOnly'));
      }
      if (nonAbrasiveOnly && p.abrasive === true) {
        failReasons.push(t('inventory.materialProperties.hardenedNozzle'));
      }
      if (loadedOnly && row.loadedSlots.length === 0) {
        failReasons.push(t('inventory.materialProperties.notLoaded'));
      }

      const partWeightG =
        jobVolumeCm3 !== null && p.density_g_cm3
          ? Math.round(jobVolumeCm3 * p.density_g_cm3 * 10) / 10
          : null;
      const partCost =
        partWeightG !== null && row.costPerKg != null
          ? Math.round((partWeightG / 1000) * row.costPerKg * 100) / 100
          : null;

      if (partWeightG !== null && !row.isCatalogOnly && row.totalRemainingG < partWeightG) {
        failReasons.push(`${Math.round(row.totalRemainingG)}g < ${Math.ceil(partWeightG)}g`);
      }

      const dryingStatus = evaluateDryingStatus(row.spool, p);
      const supportMatches = matchSupportInterfaces(
        row.spool?.material ?? row.label,
        p.support_interfaces,
        active,
        slotLabelForSpool,
      );

      return {
        ...row,
        swatchColor: row.isCatalogOnly ? '#64748b' : rgbaToPlotColor(row.spool?.rgba, idx),
        dryingStatus,
        partWeightG,
        partCost,
        supportMatches,
        passes: failReasons.length === 0,
        failReasons,
      };
    });
  }, [
    spools,
    catalog,
    assignmentMap,
    inStockOnly,
    groupByProduct,
    includeCatalog,
    minHdt,
    minTensile,
    minImpact,
    uvFilter,
    minimalFumesOnly,
    amsOnly,
    nonAbrasiveOnly,
    loadedOnly,
    jobVolumeCm3,
    t,
  ]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = allRows.filter((row) => {
      if (hideNonMatching && !row.passes) return false;
      if (q) {
        const p = row.resolved;
        const hay = [
          row.label,
          ...row.groupedSpools.map((s) => s.color_name),
          ...row.loadedSlots,
          p.best_for,
          p.avoid,
          p.chemical_resistance,
          p.post_processing,
          p.ul94_rating,
          p.source,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const numVal = (v: number | null | undefined) => (v == null ? -Infinity : v);
    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'match':
          if (a.passes !== b.passes) cmp = a.passes ? 1 : -1;
          else if (a.isCatalogOnly !== b.isCatalogOnly) cmp = a.isCatalogOnly ? -1 : 1;
          else cmp = numVal(a.resolved.hdt_045_mpa_c) - numVal(b.resolved.hdt_045_mpa_c);
          break;
        case 'material':
          cmp = a.label.localeCompare(b.label);
          break;
        case 'hdt':
          cmp = numVal(a.resolved.hdt_045_mpa_c) - numVal(b.resolved.hdt_045_mpa_c);
          break;
        case 'tensile':
          cmp = numVal(a.resolved.tensile_strength_mpa) - numVal(b.resolved.tensile_strength_mpa);
          break;
        case 'modulus':
          cmp = numVal(a.resolved.flexural_modulus_mpa) - numVal(b.resolved.flexural_modulus_mpa);
          break;
        case 'impact':
          cmp = numVal(a.resolved.impact_charpy_kj_m2) - numVal(b.resolved.impact_charpy_kj_m2);
          break;
        case 'flow':
          cmp = numVal(a.resolved.max_volumetric_flow_mm3_s) - numVal(b.resolved.max_volumetric_flow_mm3_s);
          break;
        case 'density':
          cmp = numVal(a.resolved.density_g_cm3) - numVal(b.resolved.density_g_cm3);
          break;
        case 'partCost':
          cmp = (a.partCost ?? Infinity) - (b.partCost ?? Infinity);
          break;
        case 'remaining':
          cmp = a.totalRemainingG - b.totalRemainingG;
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return filtered;
  }, [allRows, hideNonMatching, search, sortField, sortDir]);

  const matchingCount = useMemo(
    () => visibleRows.filter((r) => r.passes && !r.isCatalogOnly).length,
    [visibleRows],
  );

  // Axis definitions for customizable Ashby Scatter Plot
  const xAxisDef = useMemo(() => ASHBY_AXES.find((a) => a.key === xAxisKey) ?? ASHBY_AXES[0], [xAxisKey]);
  const yAxisDef = useMemo(() => ASHBY_AXES.find((a) => a.key === yAxisKey) ?? ASHBY_AXES[3], [yAxisKey]);

  const formatAxisUnit = (unit: string) =>
    unit.startsWith('/') ? `${currencySymbol}${unit}` : unit;

  const scatterData = useMemo(
    () =>
      visibleRows
        .map((r) => {
          const xVal = xAxisDef.extract(r.resolved, r.costPerKg);
          const yVal = yAxisDef.extract(r.resolved, r.costPerKg);
          if (xVal == null || yVal == null) return null;
          return {
            key: r.key,
            name: r.label,
            shortLabel: r.shortLabel,
            x: xVal,
            y: yVal,
            impact: r.resolved.impact_charpy_kj_m2 ?? 15,
            hdt: r.resolved.hdt_045_mpa_c,
            tensile: r.resolved.tensile_strength_mpa,
            flow: r.resolved.max_volumetric_flow_mm3_s,
            uv: formatRatingLabel(r.resolved.uv_resistance),
            remaining: Math.round(r.totalRemainingG),
            partWeightG: r.partWeightG,
            partCost: r.partCost,
            loadedSlots: r.loadedSlots,
            passes: r.passes,
            failReasons: r.failReasons,
            isCatalogOnly: r.isCatalogOnly,
            color: r.swatchColor,
          };
        })
        .filter((d): d is NonNullable<typeof d> => d !== null),
    [visibleRows, xAxisDef, yAxisDef],
  );

  const xRefLine =
    xAxisKey === 'hdt' && minHdt > 0
      ? minHdt
      : xAxisKey === 'tensile' && minTensile > 0
        ? minTensile
        : xAxisKey === 'impact' && minImpact > 0
          ? minImpact
          : null;
  const yRefLine =
    yAxisKey === 'hdt' && minHdt > 0
      ? minHdt
      : yAxisKey === 'tensile' && minTensile > 0
        ? minTensile
        : yAxisKey === 'impact' && minImpact > 0
          ? minImpact
          : null;

  // Plot 2: Thermal Limits Grouped Horizontal Bar
  const thermalBarData = useMemo(
    () =>
      [...visibleRows]
        .filter((r) => r.resolved.hdt_045_mpa_c != null)
        .sort((a, b) => (b.resolved.hdt_045_mpa_c ?? 0) - (a.resolved.hdt_045_mpa_c ?? 0))
        .slice(0, 12)
        .map((r) => ({
          key: r.key,
          name: r.shortLabel,
          fullName: r.label,
          creep: r.resolved.creep_onset_c ?? 0,
          maxUse: r.resolved.max_continuous_temp_c ?? 0,
          hdt: r.resolved.hdt_045_mpa_c ?? 0,
          passes: r.passes,
        })),
    [visibleRows],
  );

  // Plot 3: Radar Comparison
  const effectiveRadarRows = useMemo(() => {
    if (selectedRadarKeys !== null) {
      const picked = visibleRows.filter((r) => selectedRadarKeys.includes(r.key));
      if (picked.length > 0) return picked.slice(0, 5);
    }
    return visibleRows.slice(0, 4);
  }, [visibleRows, selectedRadarKeys]);

  const radarData = useMemo(() => {
    const axes: { key: string; label: string; score: (p: MaterialProperties) => number }[] = [
      { key: 'heat', label: t('inventory.materialProperties.axisHeat'), score: (p) => clamp100(((p.hdt_045_mpa_c ?? 40) / 130) * 100) },
      { key: 'tensile', label: t('inventory.materialProperties.tensile'), score: (p) => clamp100(((p.tensile_strength_mpa ?? 0) / 80) * 100) },
      { key: 'stiffness', label: t('inventory.materialProperties.stiffness'), score: (p) => clamp100(((p.flexural_modulus_mpa ?? 0) / 4000) * 100) },
      { key: 'impact', label: t('inventory.materialProperties.axisImpact'), score: (p) => clamp100(((p.impact_charpy_kj_m2 ?? 0) / 50) * 100) },
      { key: 'uv', label: 'UV', score: (p) => clamp100((uvRank(p.uv_resistance) / 6) * 100) },
      { key: 'ease', label: t('inventory.materialProperties.axisPrintEase'), score: (p) => printEaseScore(p) },
    ];
    return axes.map((axis) => {
      const point: Record<string, string | number> = { metric: axis.label };
      for (const row of effectiveRadarRows) {
        point[row.key] = axis.score(row.resolved);
      }
      return point;
    });
  }, [effectiveRadarRows, t]);

  // Plot 4: Orthotropic Strength vs. Build Angle sigma(theta) (0 deg XY -> 90 deg Z)
  const angleStrengthData = useMemo(() => {
    const angles = [0, 15, 30, 45, 60, 75, 90];
    return angles.map((angle) => {
      const point: Record<string, number> = { angle };
      for (const row of effectiveRadarRows) {
        const val = anisotropicStrengthAtAngle(
          row.resolved.tensile_strength_mpa,
          row.resolved.z_strength_ratio,
          angle,
        );
        if (val != null) point[row.key] = val;
      }
      return point;
    });
  }, [effectiveRadarRows]);

  // Head-to-Head pinned materials (up to 3)
  const pinnedRows = useMemo(
    () =>
      pinnedKeys
        .map((k) => allRows.find((r) => r.key === k))
        .filter((r): r is MaterialRow => r !== undefined),
    [pinnedKeys, allRows],
  );

  const togglePin = (key: string) => {
    setPinnedKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 3) return [...prev.slice(1), key];
      return [...prev, key];
    });
  };

  const toggleRadarKey = (key: string) => {
    const current = effectiveRadarRows.map((r) => r.key);
    if (current.includes(key)) {
      if (current.length <= 1) return;
      setSelectedRadarKeys(current.filter((k) => k !== key));
    } else {
      setSelectedRadarKeys([...current.slice(-4), key]);
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'material' || field === 'partCost' ? 'asc' : 'desc');
    }
  };

  const renderSortHeader = (field: SortField, label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(field)}
      className={`inline-flex items-center gap-1 hover:text-white transition-colors ${
        sortField === field ? 'text-bambu-green' : 'text-bambu-gray'
      }`}
    >
      <span>{label}</span>
      <ArrowUpDown className="w-3 h-3 opacity-70" />
    </button>
  );

  // Helper to highlight the winning value in the Head-to-Head diff card
  const renderDiffNumericRow = (
    label: string,
    values: (number | null | undefined)[],
    unit: string,
    higherIsBetter: boolean,
  ) => {
    const valid = values.filter((v): v is number => v != null && Number.isFinite(v));
    const best = valid.length >= 2 ? (higherIsBetter ? Math.max(...valid) : Math.min(...valid)) : null;
    const allEqual = valid.length >= 2 && valid.every((v) => v === valid[0]);
    return (
      <tr className="border-t border-bambu-dark-tertiary/50">
        <td className="py-1.5 px-3 text-bambu-gray font-medium whitespace-nowrap">{label}</td>
        {values.map((v, idx) => {
          const isWinner = best !== null && !allEqual && v === best;
          return (
            <td
              key={idx}
              className={`py-1.5 px-3 text-right whitespace-nowrap ${
                isWinner ? 'text-bambu-green font-semibold bg-bambu-green/10' : 'text-white'
              }`}
            >
              {v != null ? `${v}${unit ? ` ${unit}` : ''}` : '—'}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-view switcher: Materials & Plots | Design Guidelines */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg p-1 gap-1">
          <button
            type="button"
            onClick={() => setSubTab('materials')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              subTab === 'materials'
                ? 'bg-bambu-green text-white'
                : 'text-bambu-gray hover:text-white hover:bg-bambu-dark-tertiary'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            {t('inventory.materialProperties.subTabMaterials')}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('guidelines')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              subTab === 'guidelines'
                ? 'bg-bambu-green text-white'
                : 'text-bambu-gray hover:text-white hover:bg-bambu-dark-tertiary'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            {t('inventory.materialProperties.subTabGuidelines')}
          </button>
        </div>
      </div>

      {subTab === 'guidelines' ? (
        <DesignGuidelinesPanel catalog={catalog} />
      ) : (
        <>
      {/* Job Requirements & Estimator Card */}
      <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-bambu-green" />
            <h2 className="text-sm font-semibold text-white">
              {t('inventory.materialProperties.jobRequirements')}
            </h2>
            {hasJobRequirements && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-bambu-green/20 text-bambu-green font-medium">
                {t('inventory.materialProperties.matchingInStock', { count: matchingCount })}
              </span>
            )}
          </div>

          {/* Quick Job Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-bambu-gray flex items-center gap-1 mr-1">
              <Sparkles className="w-3.5 h-3.5 text-bambu-green" />
              {t('inventory.materialProperties.presets')}:
            </span>
            {JOB_PRESETS.map((preset) => {
              const isActive =
                minHdt === preset.minHdt &&
                minTensile === preset.minTensile &&
                minImpact === preset.minImpact &&
                uvFilter === preset.uv &&
                minimalFumesOnly === preset.minimalFumes;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                    isActive
                      ? 'bg-bambu-green/20 text-bambu-green border-bambu-green/40'
                      : 'bg-bambu-dark text-bambu-gray border-bambu-dark-tertiary hover:text-white'
                  }`}
                >
                  {t(`inventory.materialProperties.preset_${preset.id}`)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sliders + Part Size Estimator */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          <div className="bg-bambu-dark/60 rounded-lg p-2.5 border border-bambu-dark-tertiary">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-bambu-gray flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-orange-400" />
                {t('inventory.materialProperties.minHdt')}
              </span>
              <span className="font-semibold text-white">
                {minHdt > 0 ? `≥ ${minHdt} °C` : t('common.all')}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              step={5}
              value={minHdt}
              onChange={(e) => setMinHdt(Number(e.target.value))}
              className="w-full accent-bambu-green cursor-pointer"
            />
          </div>

          <div className="bg-bambu-dark/60 rounded-lg p-2.5 border border-bambu-dark-tertiary">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-bambu-gray">{t('inventory.materialProperties.minTensile')}</span>
              <span className="font-semibold text-white">
                {minTensile > 0 ? `≥ ${minTensile} MPa` : t('common.all')}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={80}
              step={5}
              value={minTensile}
              onChange={(e) => setMinTensile(Number(e.target.value))}
              className="w-full accent-bambu-green cursor-pointer"
            />
          </div>

          <div className="bg-bambu-dark/60 rounded-lg p-2.5 border border-bambu-dark-tertiary">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-bambu-gray">{t('inventory.materialProperties.minImpact')}</span>
              <span className="font-semibold text-white">
                {minImpact > 0 ? `≥ ${minImpact} kJ/m²` : t('common.all')}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={50}
              step={2}
              value={minImpact}
              onChange={(e) => setMinImpact(Number(e.target.value))}
              className="w-full accent-bambu-green cursor-pointer"
            />
          </div>

          {/* Part Volume / Reference Weight Estimator */}
          <div className="bg-bambu-dark/60 rounded-lg p-2.5 border border-bambu-dark-tertiary">
            <div className="flex items-center justify-between text-xs mb-1 gap-1">
              <span className="text-bambu-gray truncate">{t('inventory.materialProperties.partSize')}</span>
              <div className="flex rounded overflow-hidden border border-bambu-dark-tertiary text-[10px]">
                <button
                  type="button"
                  onClick={() => setJobSizeMode('g')}
                  className={`px-1.5 py-0.5 ${jobSizeMode === 'g' ? 'bg-bambu-green text-white' : 'text-bambu-gray'}`}
                  title="PLA reference grams (1.24 g/cm³)"
                >
                  g
                </button>
                <button
                  type="button"
                  onClick={() => setJobSizeMode('cm3')}
                  className={`px-1.5 py-0.5 ${jobSizeMode === 'cm3' ? 'bg-bambu-green text-white' : 'text-bambu-gray'}`}
                >
                  cm³
                </button>
              </div>
            </div>
            <input
              type="number"
              min={0}
              step="any"
              value={jobSizeInput}
              onChange={(e) => setJobSizeInput(e.target.value)}
              placeholder={jobSizeMode === 'g' ? 'e.g. 50 g (PLA)' : 'e.g. 40 cm³'}
              className="w-full px-2 py-1 rounded bg-bambu-dark-secondary border border-bambu-dark-tertiary text-xs text-white placeholder-bambu-gray/50 focus:outline-none focus:border-bambu-green"
            />
          </div>

          {/* UV + Fumes */}
          <div className="bg-bambu-dark/60 rounded-lg p-2.5 border border-bambu-dark-tertiary flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-bambu-gray flex items-center gap-1">
                <Sun className="w-3.5 h-3.5 text-yellow-400" />
                UV
              </span>
              <select
                value={uvFilter}
                onChange={(e) => setUvFilter(e.target.value as 'any' | 'good' | 'excellent')}
                className="px-2 py-0.5 rounded bg-bambu-dark-secondary border border-bambu-dark-tertiary text-xs text-white focus:outline-none focus:border-bambu-green"
              >
                <option value="any">{t('common.all')}</option>
                <option value="good">Good+</option>
                <option value="excellent">Excellent</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none hover:text-white">
              <input
                type="checkbox"
                checked={minimalFumesOnly}
                onChange={(e) => setMinimalFumesOnly(e.target.checked)}
                className="accent-bambu-green"
              />
              <Wind className="w-3.5 h-3.5 text-green-400" />
              {t('inventory.materialProperties.minimalFumesOnly')}
            </label>
          </div>
        </div>

        {/* Search + Hardware & Scope Toggles */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 text-bambu-gray absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('inventory.materialProperties.searchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary text-xs text-white placeholder-bambu-gray/60 focus:outline-none focus:border-bambu-green"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={amsOnly} onChange={(e) => setAmsOnly(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.amsOnly')}
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={nonAbrasiveOnly} onChange={(e) => setNonAbrasiveOnly(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.nonAbrasiveOnly')}
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={loadedOnly} onChange={(e) => setLoadedOnly(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.loadedOnly')}
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.inStockOnly')}
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={groupByProduct} onChange={(e) => setGroupByProduct(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.groupSimilar')}
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
            <input type="checkbox" checked={includeCatalog} onChange={(e) => setIncludeCatalog(e.target.checked)} className="accent-bambu-green" />
            {t('inventory.materialProperties.includeCatalog')}
          </label>

          {hasJobRequirements && (
            <label className="inline-flex items-center gap-1.5 text-xs text-bambu-gray cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-bambu-dark-tertiary hover:text-white">
              <input type="checkbox" checked={hideNonMatching} onChange={(e) => setHideNonMatching(e.target.checked)} className="accent-bambu-green" />
              {t('inventory.materialProperties.hideNonMatching')}
            </label>
          )}
        </div>
      </div>

      {/* Interactive Engineering Plots (2x2 grid on desktop) */}
      {visibleRows.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Plot 1: Customizable Ashby Selector Map */}
          <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {t('inventory.materialProperties.chartAshbyTitle')}
                </h3>
                <p className="text-[11px] text-bambu-gray">
                  {t('inventory.materialProperties.chartAshbySubtitle')}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {ASHBY_AXIS_PRESETS.map((ap) => {
                  const active = xAxisKey === ap.x && yAxisKey === ap.y;
                  return (
                    <button
                      key={ap.id}
                      type="button"
                      onClick={() => {
                        setXAxisKey(ap.x);
                        setYAxisKey(ap.y);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                        active
                          ? 'bg-bambu-green/20 text-bambu-green border-bambu-green/40'
                          : 'bg-bambu-dark text-bambu-gray border-bambu-dark-tertiary hover:text-white'
                      }`}
                    >
                      {t(`inventory.materialProperties.axisPreset_${ap.id}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* X / Y Axis Selectors */}
            <div className="flex flex-wrap items-center gap-2 mb-2 text-[11px]">
              <label className="flex items-center gap-1 text-bambu-gray">
                <span>X:</span>
                <select
                  value={xAxisKey}
                  onChange={(e) => setXAxisKey(e.target.value as AshbyAxisKey)}
                  className="px-1.5 py-0.5 rounded bg-bambu-dark border border-bambu-dark-tertiary text-white text-[11px] focus:outline-none focus:border-bambu-green"
                >
                  {ASHBY_AXES.map((a) => (
                    <option key={a.key} value={a.key}>
                      {t(a.labelKey)} ({formatAxisUnit(a.unit)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1 text-bambu-gray">
                <span>Y:</span>
                <select
                  value={yAxisKey}
                  onChange={(e) => setYAxisKey(e.target.value as AshbyAxisKey)}
                  className="px-1.5 py-0.5 rounded bg-bambu-dark border border-bambu-dark-tertiary text-white text-[11px] focus:outline-none focus:border-bambu-green"
                >
                  {ASHBY_AXES.map((a) => (
                    <option key={a.key} value={a.key}>
                      {t(a.labelKey)} ({formatAxisUnit(a.unit)})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="h-[245px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={t(xAxisDef.labelKey)}
                    domain={['auto', 'auto']}
                    stroke="#94a3b8"
                    fontSize={11}
                    label={{
                      value: `${t(xAxisDef.labelKey)} (${formatAxisUnit(xAxisDef.unit)})`,
                      position: 'insideBottom',
                      offset: -10,
                      fill: '#94a3b8',
                      fontSize: 10,
                    }}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={t(yAxisDef.labelKey)}
                    domain={['auto', 'auto']}
                    stroke="#94a3b8"
                    fontSize={11}
                    width={46}
                  />
                  <ZAxis type="number" dataKey="impact" range={[80, 260]} />
                  {xRefLine !== null && (
                    <ReferenceLine
                      x={xRefLine}
                      stroke="#f97316"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      label={{ value: `≥${xRefLine}`, fill: '#f97316', fontSize: 10, position: 'top' }}
                    />
                  )}
                  {yRefLine !== null && (
                    <ReferenceLine
                      y={yRefLine}
                      stroke="#38bdf8"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      label={{ value: `≥${yRefLine}`, fill: '#38bdf8', fontSize: 10, position: 'right' }}
                    />
                  )}
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as (typeof scatterData)[number];
                      return (
                        <div className="bg-bambu-dark border border-bambu-dark-tertiary rounded-lg p-2.5 text-xs shadow-xl space-y-1 max-w-[250px]">
                          <div className="font-semibold text-white flex items-center justify-between gap-2">
                            <span>{d.name}</span>
                            {d.passes ? (
                              <span className="text-bambu-green text-[10px]">✓</span>
                            ) : (
                              <span className="text-red-400 text-[10px]">✗</span>
                            )}
                          </div>
                          <div className="text-bambu-gray">
                            {t(xAxisDef.labelKey)}: <span className="text-white font-medium">{d.x} {formatAxisUnit(xAxisDef.unit)}</span>
                          </div>
                          <div className="text-bambu-gray">
                            {t(yAxisDef.labelKey)}: <span className="text-white font-medium">{d.y} {formatAxisUnit(yAxisDef.unit)}</span>
                          </div>
                          <div className="text-bambu-gray">
                            UV: <span className="text-white">{d.uv}</span>
                            {d.flow != null && <> · {d.flow} mm³/s</>}
                            {!d.isCatalogOnly && <> · {d.remaining} g</>}
                          </div>
                          {d.partWeightG != null && (
                            <div className="text-bambu-green">
                              Part: {d.partWeightG} g
                              {d.partCost != null && ` (${currencySymbol}${d.partCost.toFixed(2)})`}
                            </div>
                          )}
                          {d.loadedSlots.length > 0 && (
                            <div className="text-purple-400">AMS: {d.loadedSlots.join(', ')}</div>
                          )}
                          {d.failReasons.length > 0 && (
                            <div className="text-[11px] text-red-400 pt-0.5 border-t border-bambu-dark-tertiary">
                              {d.failReasons.join(' · ')}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Scatter
                    data={scatterData}
                    onClick={(point) => {
                      if (point?.key) setExpandedKey((prev) => (prev === point.key ? null : point.key));
                    }}
                    className="cursor-pointer"
                  >
                    {scatterData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={entry.passes ? entry.color : '#64748b'}
                        fillOpacity={entry.passes ? (entry.isCatalogOnly ? 0.5 : 0.92) : 0.28}
                        stroke={entry.passes ? '#ffffff' : '#475569'}
                        strokeWidth={entry.passes ? 1.5 : 1}
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Plot 2: Thermal Limits Grouped Horizontal Bar */}
          <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 flex flex-col">
            <div className="mb-2">
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.chartThermalTitle')}
              </h3>
              <p className="text-[11px] text-bambu-gray">
                {t('inventory.materialProperties.chartThermalSubtitle')}
              </p>
            </div>
            <div className="h-[285px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={thermalBarData}
                  layout="vertical"
                  margin={{ top: 8, right: 16, bottom: 8, left: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} horizontal={false} />
                  <XAxis type="number" unit="°C" stroke="#94a3b8" fontSize={11} domain={[0, 'auto']} />
                  <YAxis type="category" dataKey="name" stroke="#cbd5e1" fontSize={11} width={105} />
                  {minHdt > 0 && (
                    <ReferenceLine
                      x={minHdt}
                      stroke="#f97316"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                  )}
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#12151a',
                      borderColor: '#2d333f',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [`${value} °C`, String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="creep" name={t('inventory.materialProperties.creepOnset')} fill="#f59e0b" radius={[0, 3, 3, 0]} barSize={7} />
                  <Bar dataKey="maxUse" name={t('inventory.materialProperties.maxContinuous')} fill="#38bdf8" radius={[0, 3, 3, 0]} barSize={7} />
                  <Bar dataKey="hdt" name="HDT" fill="#00ae42" radius={[0, 3, 3, 0]} barSize={7} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Plot 3: Multi-Axis Radar Profile Comparison */}
          <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 flex flex-col">
            <div className="mb-1.5">
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.chartRadarTitle')}
              </h3>
              <p className="text-[11px] text-bambu-gray">
                {t('inventory.materialProperties.chartRadarSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap gap-1 mb-1">
              {visibleRows.slice(0, 8).map((row, idx) => {
                const active = effectiveRadarRows.some((r) => r.key === row.key);
                const color = CHART_PALETTE[idx % CHART_PALETTE.length];
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => toggleRadarKey(row.key)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                      active
                        ? 'text-white border-white/30 bg-bambu-dark'
                        : 'text-bambu-gray border-bambu-dark-tertiary opacity-60 hover:opacity-100'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                    {row.shortLabel}
                  </button>
                );
              })}
            </div>
            <div className="h-[245px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                  <PolarGrid stroke="#334155" />
                  <PolarAngleAxis dataKey="metric" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                  {effectiveRadarRows.map((row, idx) => {
                    const color = CHART_PALETTE[idx % CHART_PALETTE.length];
                    return (
                      <Radar
                        key={row.key}
                        name={row.shortLabel}
                        dataKey={row.key}
                        stroke={color}
                        fill={color}
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    );
                  })}
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#12151a',
                      borderColor: '#2d333f',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [`${value}/100`, String(name)]}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Plot 4: Anisotropic Strength vs. Build Angle sigma(theta) */}
          <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 flex flex-col">
            <div className="mb-2">
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.chartAngleTitle')}
              </h3>
              <p className="text-[11px] text-bambu-gray">
                {t('inventory.materialProperties.chartAngleSubtitle')}
              </p>
            </div>
            <div className="h-[265px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={angleStrengthData} margin={{ top: 10, right: 18, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis
                    dataKey="angle"
                    unit="°"
                    stroke="#94a3b8"
                    fontSize={11}
                    label={{
                      value: t('inventory.materialProperties.angleAxisLabel'),
                      position: 'insideBottom',
                      offset: -10,
                      fill: '#94a3b8',
                      fontSize: 10,
                    }}
                  />
                  <YAxis unit=" MPa" stroke="#94a3b8" fontSize={11} width={54} domain={[0, 'auto']} />
                  {minTensile > 0 && (
                    <ReferenceLine
                      y={minTensile}
                      stroke="#38bdf8"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                    />
                  )}
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#12151a',
                      borderColor: '#2d333f',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    labelFormatter={(angle) => `${angle}° (${angle === 0 ? 'XY' : angle === 90 ? 'Z' : 'Build angle'})`}
                    formatter={(value, name) => [`${value} MPa`, String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {effectiveRadarRows.map((row, idx) => {
                    const color = CHART_PALETTE[idx % CHART_PALETTE.length];
                    return (
                      <Line
                        key={row.key}
                        type="monotone"
                        dataKey={row.key}
                        name={`${row.shortLabel} (Z ${Math.round((row.resolved.z_strength_ratio ?? 0.6) * 100)}%)`}
                        stroke={color}
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Pinned Head-to-Head Diff Card (when 2-3 filaments are pinned) */}
      {pinnedRows.length >= 2 && (
        <div className="bg-bambu-dark-secondary border border-bambu-green/40 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 bg-bambu-green/10 border-b border-bambu-dark-tertiary">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Scale className="w-4 h-4 text-bambu-green" />
              <span>{t('inventory.materialProperties.headToHeadTitle')}</span>
              <span className="text-bambu-gray font-normal">
                ({t('inventory.materialProperties.headToHeadHint')})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPinnedKeys([])}
              className="text-xs text-bambu-gray hover:text-white inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              {t('common.clear')}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-bambu-dark/50">
                  <th className="py-2 px-3 text-left text-bambu-gray font-medium w-44">
                    {t('inventory.materialProperties.metric')}
                  </th>
                  {pinnedRows.map((row) => (
                    <th key={row.key} className="py-2 px-3 text-right font-semibold text-white">
                      <div className="inline-flex items-center gap-1.5">
                        {row.spool && (
                          <FilamentSwatch
                            rgba={row.spool.rgba}
                            extraColors={row.spool.extra_colors}
                            effectType={row.spool.effect_type}
                            subtype={row.spool.subtype}
                            effectSize="table"
                            className="w-3.5 h-3.5 shrink-0"
                          />
                        )}
                        <span>{row.label}</span>
                        <button
                          type="button"
                          onClick={() => togglePin(row.key)}
                          className="text-bambu-gray hover:text-red-400"
                          aria-label={t('common.remove')}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {renderDiffNumericRow(t('inventory.materialProperties.hdt'), pinnedRows.map((r) => r.resolved.hdt_045_mpa_c), '°C', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.creepOnset'), pinnedRows.map((r) => r.resolved.creep_onset_c), '°C', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.maxContinuous'), pinnedRows.map((r) => r.resolved.max_continuous_temp_c), '°C', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.tensile'), pinnedRows.map((r) => r.resolved.tensile_strength_mpa), 'MPa', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.zStrength'), pinnedRows.map((r) => anisotropicStrengthAtAngle(r.resolved.tensile_strength_mpa, r.resolved.z_strength_ratio, 90)), 'MPa', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.maxOverhang'), pinnedRows.map((r) => r.resolved.max_overhang_deg), '°', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.stiffness'), pinnedRows.map((r) => r.resolved.flexural_modulus_mpa), 'MPa', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.impactCharpy'), pinnedRows.map((r) => r.resolved.impact_charpy_kj_m2), 'kJ/m²', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.maxFlow'), pinnedRows.map((r) => r.resolved.max_volumetric_flow_mm3_s), 'mm³/s', true)}
                {renderDiffNumericRow(t('inventory.materialProperties.density'), pinnedRows.map((r) => r.resolved.density_g_cm3), 'g/cm³', false)}
                {renderDiffNumericRow(t('inventory.materialProperties.shrinkageMax'), pinnedRows.map((r) => r.resolved.shrinkage_pct_max ?? r.resolved.shrinkage_pct_min), '%', false)}
                {renderDiffNumericRow(t('inventory.materialProperties.costPerKg'), pinnedRows.map((r) => r.costPerKg != null ? Math.round(r.costPerKg * 100) / 100 : null), `${currencySymbol}/kg`, false)}
                {jobVolumeCm3 !== null && (
                  <>
                    {renderDiffNumericRow(t('inventory.materialProperties.partWeight'), pinnedRows.map((r) => r.partWeightG), 'g', false)}
                    {renderDiffNumericRow(t('inventory.materialProperties.partCost'), pinnedRows.map((r) => r.partCost), currencySymbol, false)}
                  </>
                )}
                <tr className="border-t border-bambu-dark-tertiary/50">
                  <td className="py-1.5 px-3 text-bambu-gray font-medium">UV / {t('inventory.materialProperties.fumes')}</td>
                  {pinnedRows.map((r) => (
                    <td key={r.key} className="py-1.5 px-3 text-right whitespace-nowrap space-x-1">
                      <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] ${ratingBadgeClass(r.resolved.uv_resistance)}`}>
                        UV: {formatRatingLabel(r.resolved.uv_resistance)}
                      </span>
                      <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] ${fumesBadgeClass(r.resolved.fumes_level)}`}>
                        {formatRatingLabel(r.resolved.fumes_level)}
                      </span>
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-bambu-dark-tertiary/50">
                  <td className="py-1.5 px-3 text-bambu-gray font-medium">AMS / {t('inventory.materialProperties.ul94')}</td>
                  {pinnedRows.map((r) => (
                    <td key={r.key} className="py-1.5 px-3 text-right text-white whitespace-nowrap">
                      {r.loadedSlots.length > 0 ? `AMS ${r.loadedSlots.join(', ')}` : r.resolved.ams_compatible === false ? t('inventory.materialProperties.externalOnly') : 'AMS OK'}
                      {r.resolved.ul94_rating ? ` · ${r.resolved.ul94_rating}` : ''}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full Engineering Comparison Table */}
      <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
        {visibleRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-bambu-gray">
            {t('inventory.materialProperties.noMatches')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-bambu-dark/60 border-b border-bambu-dark-tertiary">
                <tr>
                  <th className="py-2.5 pl-4 pr-2 font-medium">{renderSortHeader('material', t('inventory.material'))}</th>
                  {hasJobRequirements && (
                    <th className="py-2.5 px-2 font-medium">{renderSortHeader('match', t('inventory.materialProperties.fitColumn'))}</th>
                  )}
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('remaining', t('inventory.remaining'))}</th>
                  {jobVolumeCm3 !== null && (
                    <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('partCost', t('inventory.materialProperties.partEstColumn'))}</th>
                  )}
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('hdt', 'HDT')}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{t('inventory.materialProperties.maxUseCreep')}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('tensile', t('inventory.materialProperties.tensile'))}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('modulus', t('inventory.materialProperties.stiffness'))}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('impact', t('inventory.materialProperties.impactCharpy'))}</th>
                  <th className="py-2.5 px-2 font-medium text-right">{renderSortHeader('flow', t('inventory.materialProperties.speedShort'))}</th>
                  <th className="py-2.5 px-2 font-medium text-center">UV</th>
                  <th className="py-2.5 px-2 font-medium">{t('inventory.materialProperties.hardwareColumn')}</th>
                  <th className="py-2.5 pl-2 pr-4 font-medium text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-bambu-dark-tertiary/60">
                {visibleRows.map((row) => {
                  const p = row.resolved;
                  const isExpanded = expandedKey === row.key;
                  const isPinned = pinnedKeys.includes(row.key);
                  const toggleRow = () => setExpandedKey(isExpanded ? null : row.key);
                  const colCount = 11 + (hasJobRequirements ? 1 : 0) + (jobVolumeCm3 !== null ? 1 : 0);
                  return (
                    <Fragment key={row.key}>
                      <tr
                        className={`group hover:bg-bambu-dark/50 transition-colors ${
                          !row.passes && hasJobRequirements ? 'opacity-55' : ''
                        } ${isPinned ? 'bg-bambu-green/5' : ''}`}
                      >
                        <td onClick={toggleRow} className="py-2.5 pl-4 pr-2 min-w-[215px] cursor-pointer">
                          <div className="flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-bambu-gray shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-bambu-gray shrink-0" />
                            )}
                            {row.spool ? (
                              <FilamentSwatch
                                rgba={row.spool.rgba}
                                extraColors={row.spool.extra_colors}
                                effectType={row.spool.effect_type}
                                subtype={row.spool.subtype}
                                effectSize="table"
                                className="w-4 h-4 shrink-0"
                              />
                            ) : (
                              <span className="w-4 h-4 rounded-full border border-dashed border-bambu-gray/60 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-white truncate flex items-center gap-1.5 flex-wrap">
                                <span>{row.label}</span>
                                {row.loadedSlots.map((slot) => (
                                  <span
                                    key={slot}
                                    className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-medium"
                                  >
                                    {slot}
                                  </span>
                                ))}
                                {row.hasOverrides && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-bambu-green/20 text-bambu-green">
                                    {t('inventory.materialProperties.custom')}
                                  </span>
                                )}
                                {row.isCatalogOnly && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-bambu-dark-tertiary text-bambu-gray">
                                    {t('inventory.materialProperties.catalogBadge')}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-bambu-gray truncate">
                                {row.isCatalogOnly
                                  ? p.source || 'TDS'
                                  : row.groupedSpools.length > 1
                                    ? `${row.groupedSpools.length} spools (${row.groupedSpools.map((s) => s.color_name || '?').join(', ')})`
                                    : row.spool?.color_name || row.matchedLabel || '—'}
                              </div>
                            </div>
                          </div>
                        </td>

                        {hasJobRequirements && (
                          <td onClick={toggleRow} className="py-2.5 px-2 whitespace-nowrap cursor-pointer">
                            {row.passes ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-bambu-green/20 text-bambu-green border border-bambu-green/30">
                                <CheckCircle2 className="w-3 h-3" />
                                {t('inventory.materialProperties.fitsJob')}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-red-500/15 text-red-400 border border-red-500/30"
                                title={row.failReasons.join(' · ')}
                              >
                                <XCircle className="w-3 h-3" />
                                {row.failReasons[0]}
                              </span>
                            )}
                          </td>
                        )}

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-bambu-gray cursor-pointer">
                          {row.isCatalogOnly ? '—' : `${Math.round(row.totalRemainingG)} g`}
                        </td>

                        {jobVolumeCm3 !== null && (
                          <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap cursor-pointer">
                            {row.partWeightG != null ? (
                              <div>
                                <div className="text-white font-medium">{row.partWeightG} g</div>
                                <div className="text-[10px] text-bambu-gray">
                                  {row.partCost != null ? `${currencySymbol}${row.partCost.toFixed(2)}` : '—'}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap font-semibold text-white cursor-pointer">
                          {p.hdt_045_mpa_c != null ? `${p.hdt_045_mpa_c} °C` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-bambu-gray cursor-pointer">
                          {p.max_continuous_temp_c != null ? `${p.max_continuous_temp_c}` : '—'}
                          {' / '}
                          {p.creep_onset_c != null ? `${p.creep_onset_c} °C` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-white cursor-pointer">
                          {p.tensile_strength_mpa != null ? `${p.tensile_strength_mpa} MPa` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-bambu-gray cursor-pointer">
                          {p.flexural_modulus_mpa != null ? `${p.flexural_modulus_mpa}` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-bambu-gray cursor-pointer">
                          {p.impact_charpy_kj_m2 != null ? `${p.impact_charpy_kj_m2}` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-right whitespace-nowrap text-bambu-gray cursor-pointer">
                          {p.max_volumetric_flow_mm3_s != null ? `${p.max_volumetric_flow_mm3_s}` : '—'}
                        </td>

                        <td onClick={toggleRow} className="py-2.5 px-2 text-center whitespace-nowrap cursor-pointer">
                          <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium ${ratingBadgeClass(p.uv_resistance)}`}>
                            {formatRatingLabel(p.uv_resistance)}
                          </span>
                        </td>

                        {/* Hardware, Fumes & Drying Status Badges */}
                        <td onClick={toggleRow} className="py-2.5 px-2 cursor-pointer">
                          <div className="flex flex-wrap gap-1">
                            {row.dryingStatus.status === 'required' && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] bg-amber-500/20 text-amber-300 border-amber-500/30"
                                title={formatDrying(p.drying_temp_c, p.drying_hours, p.drying_mandatory)}
                              >
                                <Droplets className="w-2.5 h-2.5" />
                                {t('inventory.materialProperties.dryNow')}
                              </span>
                            )}
                            {row.dryingStatus.status === 'recommended' && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] bg-blue-500/15 text-blue-300 border-blue-500/30"
                                title={formatDrying(p.drying_temp_c, p.drying_hours, p.drying_mandatory)}
                              >
                                <Droplets className="w-2.5 h-2.5" />
                                {t('inventory.materialProperties.dryRecommended')}
                              </span>
                            )}
                            {p.fumes_level === 'high' && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] bg-red-500/15 text-red-300 border-red-500/30">
                                <Wind className="w-2.5 h-2.5" />
                                {t('inventory.materialProperties.ventilate')}
                              </span>
                            )}
                            {p.abrasive && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] bg-orange-500/15 text-orange-300 border-orange-500/30">
                                <ShieldAlert className="w-2.5 h-2.5" />
                                {t('inventory.materialProperties.hardenedNozzle')}
                              </span>
                            )}
                            {p.ams_compatible === false && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] bg-purple-500/15 text-purple-300 border-purple-500/30">
                                <Cpu className="w-2.5 h-2.5" />
                                {t('inventory.materialProperties.externalOnly')}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => togglePin(row.key)}
                              className={`p-1 rounded transition-colors ${
                                isPinned
                                  ? 'text-bambu-green bg-bambu-green/15'
                                  : 'text-bambu-gray hover:text-white hover:bg-bambu-dark-tertiary'
                              }`}
                              title={t('inventory.materialProperties.pinCompare')}
                            >
                              <Scale className="w-3.5 h-3.5" />
                            </button>
                            {row.spool && onEditSpoolProperties && (
                              <button
                                type="button"
                                onClick={() => onEditSpoolProperties(row.spool!)}
                                className="p-1 rounded text-bambu-gray hover:text-bambu-green hover:bg-bambu-dark-tertiary transition-colors"
                                title={t('inventory.materialProperties.editProperties')}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={colCount} className="px-6 py-3.5 bg-bambu-dark/70 border-t border-bambu-dark-tertiary/60">
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
                              {/* Col 1: Thermal & Mechanical */}
                              <div className="space-y-1.5">
                                <div className="font-semibold text-white uppercase text-[10px] tracking-wider">
                                  {t('inventory.materialProperties.sectionThermal')} &amp; {t('inventory.materialProperties.sectionMechanical')}
                                </div>
                                <div className="text-bambu-gray">
                                  Tg: <span className="text-white">{p.glass_transition_c != null ? `${p.glass_transition_c} °C` : '—'}</span>
                                  {' · '}Vicat: <span className="text-white">{p.vicat_softening_c != null ? `${p.vicat_softening_c} °C` : '—'}</span>
                                  {' · '}{t('inventory.materialProperties.density')}: <span className="text-white">{p.density_g_cm3 ?? '—'} g/cm³</span>
                                </div>
                                <div className="text-bambu-gray">
                                  {t('inventory.materialProperties.shrinkage')}: <span className="text-white">{formatShrinkage(p.shrinkage_pct_min, p.shrinkage_pct_max)}</span>
                                  {' · '}{t('inventory.materialProperties.flexuralStrength')}: <span className="text-white">{p.flexural_strength_mpa != null ? `${p.flexural_strength_mpa} MPa` : '—'}</span>
                                </div>
                                <div className="text-bambu-gray">
                                  {t('inventory.materialProperties.elongation')}: <span className="text-white">{p.elongation_at_break_pct != null ? `${p.elongation_at_break_pct}%` : '—'}</span>
                                  {' · '}{t('inventory.materialProperties.impactNotched')}: <span className="text-white">{p.impact_notched_kj_m2 != null ? `${p.impact_notched_kj_m2} kJ/m²` : '—'}</span>
                                </div>
                                <div className="text-bambu-gray flex flex-wrap items-center gap-1.5">
                                  <span>{t('inventory.materialProperties.layerAdhesion')}:</span>
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] ${ratingBadgeClass(p.layer_adhesion)}`}>
                                    {formatRatingLabel(p.layer_adhesion)}
                                  </span>
                                  <span>{t('inventory.materialProperties.snapFit')}:</span>
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] ${ratingBadgeClass(p.snap_fit_rating)}`}>
                                    {formatRatingLabel(p.snap_fit_rating)}
                                  </span>
                                </div>
                              </div>

                              {/* Col 2: Hardware, Drying & Environment */}
                              <div className="space-y-1.5">
                                <div className="font-semibold text-white uppercase text-[10px] tracking-wider flex items-center gap-1">
                                  <Gauge className="w-3 h-3 text-bambu-green" />
                                  {t('inventory.materialProperties.sectionEnvironment')}
                                </div>
                                <div className="text-bambu-gray flex flex-wrap items-center gap-1.5">
                                  <span>{t('inventory.materialProperties.moisture')}:</span>
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] ${moistureBadgeClass(p.moisture_sensitivity)}`}>
                                    {formatRatingLabel(p.moisture_sensitivity)}
                                  </span>
                                  <span>{t('inventory.materialProperties.dryingShort')}:</span>
                                  <span className="text-white">{formatDrying(p.drying_temp_c, p.drying_hours, p.drying_mandatory)}</span>
                                </div>
                                <div className="text-bambu-gray">
                                  {t('inventory.materialProperties.maxFlow')}: <span className="text-white">{p.max_volumetric_flow_mm3_s != null ? `${p.max_volumetric_flow_mm3_s} mm³/s` : '—'}</span>
                                  {' · '}{t('inventory.materialProperties.minNozzle')}: <span className="text-white">{p.min_nozzle_mm != null ? `≥${p.min_nozzle_mm} mm` : '—'}</span>
                                  {p.abrasive ? <span className="text-orange-400"> ({t('inventory.materialProperties.hardenedNozzle')})</span> : ''}
                                </div>
                                <div className="text-bambu-gray">
                                  Bed: <span className="text-white">{p.bed_temp_min_c != null || p.bed_temp_max_c != null ? `${p.bed_temp_min_c ?? '?'}–${p.bed_temp_max_c ?? '?'} °C` : '—'}</span>
                                  {' · '}{t('inventory.materialProperties.enclosure')}: <span className="text-white">{formatRatingLabel(p.enclosure_required)}</span>
                                </div>
                                <div className="text-bambu-gray">
                                  {t('inventory.materialProperties.ul94')}: <span className="text-white">{p.ul94_rating || '—'}</span>
                                  {' · '}{t('inventory.materialProperties.auxFan')}: <span className="text-white">{p.aux_fan_recommendation || '—'}</span>
                                </div>
                                <div className="text-bambu-gray">
                                  {t('inventory.materialProperties.chemicalResistance')}: <span className="text-white">{p.chemical_resistance || '—'}</span>
                                </div>
                              </div>

                              {/* Col 3: AMS Support Interface Pairing */}
                              <div className="space-y-1.5">
                                <div className="font-semibold text-white uppercase text-[10px] tracking-wider flex items-center gap-1">
                                  <Layers className="w-3 h-3 text-purple-400" />
                                  {t('inventory.materialProperties.supportInterfaces')}
                                </div>
                                {row.supportMatches.length === 0 ? (
                                  <div className="text-bambu-gray">—</div>
                                ) : (
                                  <div className="space-y-1.5">
                                    {row.supportMatches.map((m) => (
                                      <div key={m.interfaceMaterial} className="bg-bambu-dark-secondary/80 rounded p-2 border border-bambu-dark-tertiary">
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="font-medium text-white">{m.interfaceMaterial}</span>
                                          {m.inStockSpools.length > 0 ? (
                                            <span className="text-[10px] text-bambu-green">
                                              {m.inStockSpools.length} {t('inventory.materialProperties.inStockBadge')}
                                            </span>
                                          ) : (
                                            <span className="text-[10px] text-bambu-gray">
                                              {t('inventory.materialProperties.notInStock')}
                                            </span>
                                          )}
                                        </div>
                                        {m.inStockSpools.length > 0 && (
                                          <div className="text-[11px] text-bambu-gray mt-0.5 truncate">
                                            {m.inStockSpools
                                              .slice(0, 3)
                                              .map((s) => `${s.label}${s.slotLabel ? ` [${s.slotLabel}]` : ''}`)
                                              .join(', ')}
                                          </div>
                                        )}
                                        {m.tip && (
                                          <div className="text-[10px] text-blue-300/90 mt-0.5">{m.tip}</div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Col 4: Guidance */}
                              <div className="space-y-1.5">
                                <div className="font-semibold text-white uppercase text-[10px] tracking-wider">
                                  {t('inventory.materialProperties.guidance')}
                                </div>
                                {p.best_for && (
                                  <div className="text-bambu-gray">
                                    <span className="text-bambu-green font-medium">{t('inventory.materialProperties.bestFor')}:</span>{' '}
                                    <span className="text-white">{p.best_for}</span>
                                  </div>
                                )}
                                {p.avoid && (
                                  <div className="text-bambu-gray">
                                    <span className="text-red-400 font-medium">{t('inventory.materialProperties.avoid')}:</span>{' '}
                                    <span className="text-white">{p.avoid}</span>
                                  </div>
                                )}
                                {p.post_processing && (
                                  <div className="text-bambu-gray">
                                    <span>{t('inventory.materialProperties.postProcessing')}:</span>{' '}
                                    <span className="text-white">{p.post_processing}</span>
                                  </div>
                                )}
                                {p.source && (
                                  <div className="text-[11px] text-bambu-gray/70">
                                    {t('inventory.materialProperties.source')}: {p.source}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 py-2.5 border-t border-bambu-dark-tertiary flex flex-wrap items-center justify-between gap-2 text-xs text-bambu-gray">
          <span>
            {t('inventory.materialProperties.showingCount', { count: visibleRows.length })} ·{' '}
            {t('inventory.materialProperties.pinHint')}
          </span>
          <span>{t('inventory.materialProperties.dryingMandatoryNote')}</span>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
