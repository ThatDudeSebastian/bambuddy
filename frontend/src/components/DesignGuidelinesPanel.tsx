import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  Ruler,
  Layers,
  Wrench,
  Sparkles,
  Calculator,
  Type,
  Sliders,
} from 'lucide-react';
import type { MaterialPropertyCatalogEntry } from '../api/client';

interface DesignGuidelinesPanelProps {
  catalog: MaterialPropertyCatalogEntry[];
}

interface ToleranceRule {
  id: string;
  feature: string;
  radialClearance: string;
  diametralDiff: string;
  cadRule: string;
  slicerTip: string;
}

interface InsertRow {
  size: string;
  holeMm: string;
  minWallMm: string;
  minDepthMm: string;
  counterbore: string;
}

interface InfillPatternRow {
  name: string;
  useCase: string;
  notes: string;
}

interface SlicerRecipe {
  category: 'supports' | 'surface' | 'speed';
  title: string;
  settings: string;
  why: string;
}

const CAD_TOLERANCE_RULES: ToleranceRule[] = [
  {
    id: 'press-fit',
    feature: 'Rigid Press-Fit (Dowel / Bearing / Magnet Pocket)',
    radialClearance: '0.05–0.08 mm / side',
    diametralDiff: '+0.10 to +0.15 mm Ø',
    cadRule: 'Add 0.4 mm × 45° lead-in chamfer at hole entry and tiny relief grooves in sharp corners.',
    slicerTip: 'X-Y Hole Compensation +0.05 to +0.10 mm if poly-holes print undersized.',
  },
  {
    id: 'slip-fit',
    feature: 'Snug Slip-Fit (Removable Lid / Drawer Slide)',
    radialClearance: '0.15–0.20 mm / side',
    diametralDiff: '+0.30 to +0.40 mm total',
    cadRule: 'Orient sliding rails in XY plane so layer lines slide parallel instead of ratcheting.',
    slicerTip: 'Wall Printing Order: Inner / Outer / Inner for best dimensional accuracy.',
  },
  {
    id: 'hinge',
    feature: 'Print-in-Place Hinge / Articulated Joint / Captive Gear',
    radialClearance: '0.25–0.30 mm gap',
    diametralDiff: '0.50–0.60 mm diametral gap',
    cadRule: 'Model 45° conical pins inside cylindrical sockets so the joint prints support-free.',
    slicerTip: 'Elephant Foot Compensation = 0.15 mm so layer 1 never fuses the hinge shut.',
  },
  {
    id: 'teardrop',
    feature: 'Horizontal Holes (No-Support Teardrop Trick)',
    radialClearance: '45° crown (90° apex)',
    diametralDiff: '+0.15 mm on nominal Ø (>6 mm)',
    cadRule: 'Horizontal round holes >6 mm sag by ~0.2–0.4 mm at the crown; extend top arc into a 45° teardrop.',
    slicerTip: 'Model teardrop directly in CAD or enable "Make overhangs printable".',
  },
  {
    id: 'chamfer',
    feature: 'First-Layer Bottom Chamfer (Anti-Elephant-Foot)',
    radialClearance: '0.40–0.60 mm × 45°',
    diametralDiff: 'All build-plate edges',
    cadRule: 'Chamfer (never fillet!) bottom edges touching the plate to eliminate sharp squished lips.',
    slicerTip: 'Pair with 0.15 mm Elephant Foot Compensation in OrcaSlicer / Bambu Studio.',
  },
  {
    id: 'support-hole',
    feature: 'Minimum Hole Diameter for Support Removal',
    radialClearance: 'Ø ≥ 4.0 mm',
    diametralDiff: '≥ 4.0 mm clear bore',
    cadRule: 'Avoid placing supports inside bores smaller than 4.0 mm; use 0.20 mm sacrificial bridge layer for counterbores.',
    slicerTip: 'Drill out the 1-layer (0.20 mm) sacrificial membrane cleanly after printing.',
  },
  {
    id: 'threads',
    feature: '3D-Printed Threads (e.g. M30×1.5 TRV / Hose Adapters)',
    radialClearance: '0.15–0.20 mm flank offset',
    diametralDiff: '+0.30–0.40 mm internal Ø (plus shrinkage)',
    cadRule: 'Print vertically along thread axis; add 45° lead-in chamfer on first thread turn; ≥4 walls so ring does not split.',
    slicerTip: 'Use 0.12–0.16 mm layer height; for ASA/ABS add ~+0.5% XY shrinkage compensation or test ring first.',
  },
];

const HEAT_SET_INSERTS: InsertRow[] = [
  { size: 'M2', holeMm: 'Ø 3.2 mm', minWallMm: '≥ 1.6 mm (4 walls)', minDepthMm: 'insert + 1.0 mm', counterbore: '0.5 mm × 45° top lead-in' },
  { size: 'M2.5', holeMm: 'Ø 4.0 mm', minWallMm: '≥ 1.6 mm (4 walls)', minDepthMm: 'insert + 1.0 mm', counterbore: '0.5 mm × 45° top lead-in' },
  { size: 'M3', holeMm: 'Ø 4.0 mm', minWallMm: '≥ 1.6–2.0 mm (4–5 walls)', minDepthMm: 'insert + 1.0 mm', counterbore: '0.5 mm counterbore flush lip' },
  { size: 'M4', holeMm: 'Ø 5.6 mm', minWallMm: '≥ 2.0 mm (5 walls)', minDepthMm: 'insert + 1.5 mm', counterbore: '0.5 mm counterbore flush lip' },
  { size: 'M5', holeMm: 'Ø 6.4 mm', minWallMm: '≥ 2.4 mm (6 walls)', minDepthMm: 'insert + 1.5 mm', counterbore: '0.6 mm counterbore flush lip' },
];

const INFILL_LOAD_TABLE = [
  { use: 'Decoration / Light', pct: '10%', pattern: 'Lightning / Aligned Rect.', walls: '2 walls (0.8 mm)' },
  { use: 'Standard Everyday', pct: '15%', pattern: 'Aligned Rect. / Adaptive Cubic', walls: '2–3 walls (0.8–1.2 mm)' },
  { use: 'Functional Part', pct: '30%', pattern: 'Adaptive Cubic', walls: '4 walls (1.6 mm)' },
  { use: 'Structural / Clamped', pct: '50%', pattern: 'Adaptive Cubic / Gyroid', walls: '5–6 walls (2.0–2.4 mm)' },
  { use: 'Solid / Max Torque', pct: '100%', pattern: 'Rectilinear (or 8+ walls)', walls: 'Solid ring / boss' },
];

const INFILL_PATTERNS: InfillPatternRow[] = [
  { name: 'Aligned Rectangular', useCase: 'Optical / visual parts', notes: 'Uniform grid; add random solid infill layer for stiffness.' },
  { name: 'Adaptive Cubic', useCase: 'Structural (default choice)', notes: 'Denser near surfaces, sparse inside — saves material & time.' },
  { name: 'Gyroid', useCase: 'Isotropic load distribution', notes: 'Equal strength in X/Y/Z, no crossing lines; slightly slower.' },
  { name: 'Lightning', useCase: 'Fast top-surface support', notes: 'Minimal internal branches only where top skins need support.' },
  { name: 'Spiral (Vase) Mode', useCase: 'Single-wall hollow shells', notes: 'One continuous outer wall, zero seam, no top/infill.' },
];

const SLICER_RECIPES: SlicerRecipe[] = [
  {
    category: 'supports',
    title: 'AMS Zero-Gap Support Interface (PLA ↔ PETG)',
    settings: 'Support base = Main · Interface = PETG/PLA · Top/Bottom Z = 0.00 mm · Interface layers = 3 · Spacing = 0.00 mm · Flush ≥ 700 mm³ · Bed 60 °C',
    why: 'Mirror-smooth overhang undersides with effortless breakaway; high flush prevents layer-bond contamination.',
  },
  {
    category: 'supports',
    title: 'Single-Material Tree Supports (0.4 mm Nozzle)',
    settings: 'Tree (Auto) Organic/Hybrid · Top Z = 0.20 mm (PLA) / 0.24 mm (PETG) · 3 Interface layers · Interface spacing = 0.20 mm · Tree brim = 5 mm',
    why: 'Default 0.50 mm spacing lets overhang lines sag; tightening to 0.20 mm gives crisp undersides.',
  },
  {
    category: 'supports',
    title: 'Flat 90° Overhangs & Counterbores (No AMS Swap)',
    settings: 'Normal (Auto) Snug · Top Z = 0.16–0.20 mm · Concentric interface (0.15 mm) · CAD: 0.20 mm sacrificial bridge layer on counterbores',
    why: 'Eliminates drooping screw-head pockets without wasting filament on supports inside small bores.',
  },
  {
    category: 'surface',
    title: 'Scarf Joint Seam (Hide Z-Seam on Cylinders)',
    settings: 'Seam → Scarf joint: Contour & Hole · Length = 20 mm · Steps = 15 · Speed = 80 mm/s · Wipe on loop = ON',
    why: 'Ramps layer start/end smoothly so cylindrical housings & adapters lose the vertical seam scar.',
  },
  {
    category: 'surface',
    title: 'Fuzzy Skin (Injection-Molded OEM Texture)',
    settings: 'Fuzzy Skin: Contour · Subtle OEM: Point dist 0.25 mm, Thickness 0.15 mm · Grip: 0.40 mm / 0.30 mm · Block threads with Modifier!',
    why: 'Completely masks layer lines and VFAs on enclosures and handles.',
  },
  {
    category: 'surface',
    title: 'Top Surface Ironing (P1S Calibrated)',
    settings: 'Ironing: All top surfaces · Speed = 65 mm/s · Flow = 22–28% · Line spacing = 0.15 mm · Min 5 Top Shell Layers',
    why: 'Default 10% flow under-extrudes on P1S; 22–28% yields satin-flat top faces.',
  },
  {
    category: 'surface',
    title: 'Eliminate VFAs & Benchy Hull Line',
    settings: 'Wall order = Inner / Outer / Inner · Outer wall speed: AVOID 65–115 mm/s → use 50 mm/s (gloss/Silk) or 180–200 mm/s (matte)',
    why: 'Avoids CoreXY 2 mm belt-tooth resonance band and locks exterior dimensional consistency.',
  },
  {
    category: 'surface',
    title: 'Golden P1S Aux-Fan & Chamber Rule',
    settings: 'Aux Fan = 0% for ALL PETG / ABS / ASA / TPU and large flat PLA · PLA: top glass open · ABS/ASA: closed + 15–20 min heat-soak @ 100 °C bed',
    why: 'Prevents left-side bed warping and layer delamination from asymmetric Aux airflow.',
  },
  {
    category: 'speed',
    title: 'Fast Prints & Local Structural Reinforcement',
    settings: 'Use 0.6 mm nozzle for structural parts · Adaptive Layer Height (0.08–0.24 mm + 3× Smooth) · Extra internal holes/bosses create local wall rings',
    why: 'Walls drive bending stiffness far more than infill %; internal modifier holes add ribs exactly where needed.',
  },
];

type FitPresetKey = 'press' | 'slip' | 'hinge' | 'thread';

const FIT_PRESETS: Record<FitPresetKey, { label: string; radialMm: number; note: string }> = {
  press: { label: 'Press-Fit (+0.06 mm/side)', radialMm: 0.06, note: 'Rigid dowel / bearing / magnet pocket' },
  slip: { label: 'Slip-Fit (+0.18 mm/side)', radialMm: 0.18, note: 'Removable lid / sliding part' },
  hinge: { label: 'Print-in-Place (+0.28 mm/side)', radialMm: 0.28, note: 'Articulated hinge / rotating joint' },
  thread: { label: 'Internal Thread (+0.18 mm/side)', radialMm: 0.18, note: 'Mating onto metal/plastic external thread (e.g. M30×1.5)' },
};

export function DesignGuidelinesPanel({ catalog }: DesignGuidelinesPanelProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');

  // Interactive CAD Fit & Shrinkage Calculator state
  const [nominalMm, setNominalMm] = useState<string>('30');
  const [fitType, setFitType] = useState<FitPresetKey>('thread');
  const [selectedMatKey, setSelectedMatKey] = useState<string>('asa');

  const selectedCatalogEntry = useMemo(
    () => catalog.find((e) => e.key === selectedMatKey) ?? catalog[0] ?? null,
    [catalog, selectedMatKey],
  );

  const fitCalc = useMemo(() => {
    const nom = Number(nominalMm);
    if (!Number.isFinite(nom) || nom <= 0) return null;
    const fit = FIT_PRESETS[fitType];
    const shrinkMin = selectedCatalogEntry?.properties.shrinkage_pct_min ?? 0.2;
    const shrinkMax = selectedCatalogEntry?.properties.shrinkage_pct_max ?? shrinkMin;
    const avgShrinkPct = (shrinkMin + shrinkMax) / 2;
    const shrinkCompFactor = 1 + avgShrinkPct / 100;

    const diametralClearance = fit.radialMm * 2;
    const cadHoleMm = (nom + diametralClearance) * shrinkCompFactor;
    const cadShaftMm = Math.max(0.1, (nom - diametralClearance) * shrinkCompFactor);

    return {
      avgShrinkPct: Math.round(avgShrinkPct * 100) / 100,
      diametralClearance: Math.round(diametralClearance * 100) / 100,
      cadHoleMm: Math.round(cadHoleMm * 100) / 100,
      cadShaftMm: Math.round(cadShaftMm * 100) / 100,
      scalePct: Math.round(shrinkCompFactor * 10000) / 100,
    };
  }, [nominalMm, fitType, selectedCatalogEntry]);

  const q = search.trim().toLowerCase();

  const filteredTolerances = useMemo(
    () =>
      !q
        ? CAD_TOLERANCE_RULES
        : CAD_TOLERANCE_RULES.filter((r) =>
            `${r.feature} ${r.radialClearance} ${r.diametralDiff} ${r.cadRule} ${r.slicerTip}`.toLowerCase().includes(q),
          ),
    [q],
  );

  const filteredInserts = useMemo(
    () =>
      !q
        ? HEAT_SET_INSERTS
        : HEAT_SET_INSERTS.filter((r) =>
            `${r.size} ${r.holeMm} ${r.minWallMm} ${r.counterbore} ruthex brass insert gewindeeinsatz`.toLowerCase().includes(q),
          ),
    [q],
  );

  const filteredRecipes = useMemo(
    () =>
      !q
        ? SLICER_RECIPES
        : SLICER_RECIPES.filter((r) =>
            `${r.category} ${r.title} ${r.settings} ${r.why}`.toLowerCase().includes(q),
          ),
    [q],
  );

  return (
    <div className="space-y-4">
      {/* Top Bar: Search + Interactive CAD Fit & Shrinkage Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Interactive CAD Fit & Shrinkage Calculator */}
        <div className="lg:col-span-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-bambu-green" />
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.fitCalcTitle')}
              </h3>
            </div>
            <span className="text-[11px] text-bambu-gray">
              {t('inventory.materialProperties.fitCalcSubtitle')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-bambu-gray mb-1">
                {t('inventory.materialProperties.nominalDim')} (mm)
              </label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                value={nominalMm}
                onChange={(e) => setNominalMm(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary text-sm text-white focus:outline-none focus:border-bambu-green"
              />
            </div>

            <div>
              <label className="block text-[11px] text-bambu-gray mb-1">
                {t('inventory.materialProperties.fitType')}
              </label>
              <select
                value={fitType}
                onChange={(e) => setFitType(e.target.value as FitPresetKey)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary text-sm text-white focus:outline-none focus:border-bambu-green"
              >
                {(Object.entries(FIT_PRESETS) as [FitPresetKey, (typeof FIT_PRESETS)[FitPresetKey]][]).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-bambu-gray mb-1">
                {t('inventory.material')} ({t('inventory.materialProperties.shrinkage')})
              </label>
              <select
                value={selectedMatKey}
                onChange={(e) => setSelectedMatKey(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary text-sm text-white focus:outline-none focus:border-bambu-green"
              >
                {catalog.map((e) => (
                  <option key={e.key} value={e.key}>
                    {e.label} ({e.properties.shrinkage_pct_min ?? 0.2}–{e.properties.shrinkage_pct_max ?? 0.2}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {fitCalc && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="bg-bambu-dark rounded-lg p-2.5 border border-bambu-green/30">
                <div className="text-[10px] text-bambu-gray uppercase">
                  {t('inventory.materialProperties.cadHoleTarget')}
                </div>
                <div className="text-base font-bold text-bambu-green">Ø {fitCalc.cadHoleMm.toFixed(2)} mm</div>
                <div className="text-[10px] text-bambu-gray">+{fitCalc.diametralClearance} mm + {fitCalc.avgShrinkPct}%</div>
              </div>
              <div className="bg-bambu-dark rounded-lg p-2.5 border border-bambu-dark-tertiary">
                <div className="text-[10px] text-bambu-gray uppercase">
                  {t('inventory.materialProperties.cadShaftTarget')}
                </div>
                <div className="text-base font-bold text-white">Ø {fitCalc.cadShaftMm.toFixed(2)} mm</div>
                <div className="text-[10px] text-bambu-gray">−{fitCalc.diametralClearance} mm + {fitCalc.avgShrinkPct}%</div>
              </div>
              <div className="bg-bambu-dark rounded-lg p-2.5 border border-bambu-dark-tertiary">
                <div className="text-[10px] text-bambu-gray uppercase">
                  {t('inventory.materialProperties.slicerScale')}
                </div>
                <div className="text-base font-bold text-white">{fitCalc.scalePct.toFixed(2)}%</div>
                <div className="text-[10px] text-bambu-gray">XY shrinkage factor</div>
              </div>
              <div className="bg-bambu-dark rounded-lg p-2.5 border border-bambu-dark-tertiary">
                <div className="text-[10px] text-bambu-gray uppercase">Note</div>
                <div className="text-[11px] text-white leading-snug mt-0.5">{FIT_PRESETS[fitType].note}</div>
              </div>
            </div>
          )}
        </div>

        {/* Quick Search + Text / Embossing Rules */}
        <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Search className="w-4 h-4 text-bambu-green" />
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.filterGuidelines')}
              </h3>
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('inventory.materialProperties.guidelinesSearchPlaceholder')}
              className="w-full px-3 py-1.5 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary text-xs text-white placeholder-bambu-gray/60 focus:outline-none focus:border-bambu-green"
            />
          </div>

          <div className="bg-bambu-dark/70 rounded-lg p-3 border border-bambu-dark-tertiary space-y-1.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <Type className="w-3.5 h-3.5 text-blue-400" />
              {t('inventory.materialProperties.textRulesTitle')}
            </div>
            <ul className="space-y-1 text-bambu-gray list-disc list-inside">
              <li>Font: <span className="text-white font-medium">Rubik</span> (clean, uniform stroke widths)</li>
              <li>Min text height: <span className="text-white font-medium">≥ 3.0 mm</span> (0.4 mm nozzle)</li>
              <li>Engraving / emboss depth: <span className="text-white font-medium">&gt; 0.4 mm</span> (≥ 2 layers)</li>
              <li>Min bore for support removal: <span className="text-white font-medium">Ø ≥ 4.0 mm</span></li>
            </ul>
          </div>
        </div>
      </div>

      {/* Section 1: CAD Tolerances & Fits */}
      {filteredTolerances.length > 0 && (
        <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-bambu-dark-tertiary flex items-center gap-2">
            <Ruler className="w-4 h-4 text-bambu-green" />
            <h3 className="text-sm font-semibold text-white">
              {t('inventory.materialProperties.cadTolerancesTitle')}
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-bambu-dark/60 border-b border-bambu-dark-tertiary text-bambu-gray">
                <tr>
                  <th className="py-2 px-4 font-medium">Feature / Joint</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Radial / Per-Side</th>
                  <th className="py-2 px-3 font-medium whitespace-nowrap">Total / Diametral</th>
                  <th className="py-2 px-3 font-medium">CAD Design Rule (Inventor)</th>
                  <th className="py-2 px-4 font-medium">P1S / Slicer Tip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-bambu-dark-tertiary/60">
                {filteredTolerances.map((rule) => (
                  <tr key={rule.id} className="hover:bg-bambu-dark/40">
                    <td className="py-2.5 px-4 font-medium text-white">{rule.feature}</td>
                    <td className="py-2.5 px-3 text-bambu-green font-medium whitespace-nowrap">{rule.radialClearance}</td>
                    <td className="py-2.5 px-3 text-white whitespace-nowrap">{rule.diametralDiff}</td>
                    <td className="py-2.5 px-3 text-bambu-gray">{rule.cadRule}</td>
                    <td className="py-2.5 px-4 text-bambu-gray">{rule.slicerTip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section 2: Heat-Set Brass Inserts + Walls & Infill */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredInserts.length > 0 && (
          <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-bambu-dark-tertiary flex items-center gap-2">
              <Wrench className="w-4 h-4 text-orange-400" />
              <h3 className="text-sm font-semibold text-white">
                {t('inventory.materialProperties.heatSetTitle')}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-bambu-dark/60 border-b border-bambu-dark-tertiary text-bambu-gray">
                  <tr>
                    <th className="py-2 px-4 font-medium">Thread</th>
                    <th className="py-2 px-3 font-medium">CAD Hole</th>
                    <th className="py-2 px-3 font-medium">Wall Around Boss</th>
                    <th className="py-2 px-4 font-medium">Top Entry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-bambu-dark-tertiary/60">
                  {filteredInserts.map((ins) => (
                    <tr key={ins.size} className="hover:bg-bambu-dark/40">
                      <td className="py-2 px-4 font-semibold text-white">{ins.size}</td>
                      <td className="py-2 px-3 text-bambu-green font-medium">{ins.holeMm}</td>
                      <td className="py-2 px-3 text-white">{ins.minWallMm}</td>
                      <td className="py-2 px-4 text-bambu-gray">{ins.counterbore}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-bambu-dark-tertiary flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-white">
              {t('inventory.materialProperties.wallsInfillTitle')}
            </h3>
          </div>
          <div className="p-4 space-y-3 text-xs">
            <table className="w-full text-left border-collapse">
              <thead className="text-bambu-gray border-b border-bambu-dark-tertiary">
                <tr>
                  <th className="pb-1.5 font-medium">Load Class</th>
                  <th className="pb-1.5 font-medium">Infill</th>
                  <th className="pb-1.5 font-medium">Walls (0.4 mm)</th>
                  <th className="pb-1.5 font-medium">Pattern</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-bambu-dark-tertiary/50">
                {INFILL_LOAD_TABLE.map((row) => (
                  <tr key={row.use}>
                    <td className="py-1.5 text-white font-medium">{row.use}</td>
                    <td className="py-1.5 text-bambu-green font-semibold">{row.pct}</td>
                    <td className="py-1.5 text-white">{row.walls}</td>
                    <td className="py-1.5 text-bambu-gray">{row.pattern}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {INFILL_PATTERNS.map((pat) => (
                <div key={pat.name} className="bg-bambu-dark/60 rounded-lg p-2 border border-bambu-dark-tertiary">
                  <div className="font-medium text-white">{pat.name} <span className="text-[10px] text-bambu-green">· {pat.useCase}</span></div>
                  <div className="text-[11px] text-bambu-gray mt-0.5">{pat.notes}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Section 2b: P1S Filament-Specific Overhang, Hole Comp, Anisotropy & Brim Rules */}
      {catalog.length > 0 && (
        <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-bambu-dark-tertiary flex items-center gap-2">
            <Sliders className="w-4 h-4 text-bambu-green" />
            <h3 className="text-sm font-semibold text-white">
              {t('inventory.materialProperties.p1sFilamentRulesTitle')}
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-bambu-dark/60 border-b border-bambu-dark-tertiary text-bambu-gray">
                <tr>
                  <th className="py-2 px-4 font-medium">{t('inventory.material')}</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">{t('inventory.materialProperties.maxOverhang')}</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">{t('inventory.materialProperties.zStrengthRatio')}</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">{t('inventory.materialProperties.xyHoleComp')}</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">{t('inventory.materialProperties.shrinkage')}</th>
                  <th className="py-2 px-4 font-medium">{t('inventory.materialProperties.brimRule')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-bambu-dark-tertiary/60">
                {catalog
                  .filter((e) => !q || `${e.label} ${e.material} ${e.properties.brim_recommendation ?? ''}`.toLowerCase().includes(q))
                  .map((e) => {
                    const p = e.properties;
                    return (
                      <tr key={e.key} className="hover:bg-bambu-dark/40">
                        <td className="py-2 px-4 font-medium text-white whitespace-nowrap">{e.label}</td>
                        <td className="py-2 px-3 text-right text-bambu-green font-medium whitespace-nowrap">
                          {p.max_overhang_deg != null ? `${p.max_overhang_deg}°` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-white whitespace-nowrap">
                          {p.z_strength_ratio != null ? `${Math.round(p.z_strength_ratio * 100)}%` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-white whitespace-nowrap">
                          {p.xy_hole_comp_mm != null ? `+${p.xy_hole_comp_mm.toFixed(2)} mm` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-bambu-gray whitespace-nowrap">
                          {p.shrinkage_pct_min != null ? `${p.shrinkage_pct_min}–${p.shrinkage_pct_max ?? p.shrinkage_pct_min}%` : '—'}
                        </td>
                        <td className="py-2 px-4 text-bambu-gray">{p.brim_recommendation || '—'}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section 3: P1S + AMS Slicer Best Practices */}
      {filteredRecipes.length > 0 && (
        <div className="bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-bambu-dark-tertiary flex items-center gap-2">
            <Sliders className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-semibold text-white">
              {t('inventory.materialProperties.slicerRecipesTitle')}
            </h3>
          </div>
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredRecipes.map((rec) => (
              <div
                key={rec.title}
                className="bg-bambu-dark/70 rounded-lg p-3 border border-bambu-dark-tertiary flex flex-col justify-between gap-2 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-white">{rec.title}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-medium ${
                        rec.category === 'supports'
                          ? 'bg-purple-500/20 text-purple-300'
                          : rec.category === 'surface'
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-bambu-green/20 text-bambu-green'
                      }`}
                    >
                      {rec.category}
                    </span>
                  </div>
                  <div className="text-bambu-green/90 font-mono text-[11px] leading-relaxed bg-bambu-dark-secondary/80 rounded p-2 border border-bambu-dark-tertiary/60">
                    {rec.settings}
                  </div>
                </div>
                <div className="text-bambu-gray flex items-start gap-1.5 text-[11px]">
                  <Sparkles className="w-3 h-3 text-bambu-green shrink-0 mt-0.5" />
                  <span>{rec.why}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
