import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, Flame, Dumbbell, ShieldCheck, Info } from 'lucide-react';
import type {
  MaterialEnclosureLevel,
  MaterialFumesLevel,
  MaterialMoistureLevel,
  MaterialProperties,
  MaterialPropertyCatalogEntry,
  MaterialRatingLevel,
} from '../../api/client';
import {
  ENCLOSURE_OPTIONS,
  FUMES_OPTIONS,
  MOISTURE_OPTIONS,
  RATING_OPTIONS,
  formatRatingLabel,
  resolveClientMaterialProperties,
} from '../../utils/materialProperties';

interface MaterialPropertiesSectionProps {
  material: string;
  subtype: string;
  brand: string;
  catalog: MaterialPropertyCatalogEntry[];
  overrides: MaterialProperties;
  onChange: (next: MaterialProperties) => void;
  disabled?: boolean;
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function MaterialPropertiesSection({
  material,
  subtype,
  brand,
  catalog,
  overrides,
  onChange,
  disabled = false,
}: MaterialPropertiesSectionProps) {
  const { t } = useTranslation();

  const resolvedInfo = useMemo(
    () => resolveClientMaterialProperties(catalog, material, subtype, brand, overrides),
    [catalog, material, subtype, brand, overrides],
  );

  const { defaults, overriddenFields, matchedLabel } = resolvedInfo;
  const overrideCount = overriddenFields.size;

  const setField = <K extends keyof MaterialProperties>(key: K, value: MaterialProperties[K]) => {
    const next: MaterialProperties = { ...overrides };
    if (value === null || value === undefined || value === '') {
      delete next[key];
    } else {
      next[key] = value;
    }
    onChange(next);
  };

  const resetAll = () => onChange({});

  const fieldInputClass = (key: keyof MaterialProperties) =>
    `w-full px-2.5 py-1.5 rounded-lg bg-bambu-dark border text-sm text-white placeholder-bambu-gray/60 focus:outline-none focus:border-bambu-green ${
      overriddenFields.has(key) ? 'border-bambu-green/70' : 'border-bambu-dark-tertiary'
    } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`;

  const renderNumberField = (
    key: keyof MaterialProperties,
    label: string,
    unit: string,
    step = 'any',
  ) => {
    const overrideVal = overrides[key];
    const defaultVal = defaults[key];
    const isCustom = overriddenFields.has(key);
    return (
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <label className="text-xs text-bambu-gray font-medium truncate">
            {label} {unit && <span className="opacity-70">({unit})</span>}
          </label>
          {isCustom && !disabled && (
            <button
              type="button"
              onClick={() => setField(key, null)}
              className="text-[10px] text-bambu-green hover:underline shrink-0"
              title={t('inventory.materialProperties.resetField')}
            >
              {t('inventory.materialProperties.custom')}
            </button>
          )}
        </div>
        <input
          type="number"
          step={step}
          disabled={disabled}
          value={typeof overrideVal === 'number' ? overrideVal : ''}
          placeholder={defaultVal != null ? `${defaultVal}` : '—'}
          onChange={(e) => setField(key, parseNumber(e.target.value) as never)}
          className={fieldInputClass(key)}
        />
      </div>
    );
  };

  const renderSelectField = <T extends string>(
    key: keyof MaterialProperties,
    label: string,
    options: readonly T[],
  ) => {
    const overrideVal = (overrides[key] as string | null | undefined) ?? '';
    const defaultVal = defaults[key] as string | null | undefined;
    const isCustom = overriddenFields.has(key);
    return (
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <label className="text-xs text-bambu-gray font-medium truncate">{label}</label>
          {isCustom && !disabled && (
            <button
              type="button"
              onClick={() => setField(key, null)}
              className="text-[10px] text-bambu-green hover:underline shrink-0"
              title={t('inventory.materialProperties.resetField')}
            >
              {t('inventory.materialProperties.custom')}
            </button>
          )}
        </div>
        <select
          disabled={disabled}
          value={overrideVal}
          onChange={(e) => setField(key, (e.target.value || null) as never)}
          className={fieldInputClass(key)}
        >
          <option value="">
            {defaultVal
              ? `${formatRatingLabel(defaultVal)} (${t('inventory.materialProperties.defaultTag')})`
              : '—'}
          </option>
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {formatRatingLabel(opt)}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const renderTextField = (key: keyof MaterialProperties, label: string) => {
    const overrideVal = (overrides[key] as string | null | undefined) ?? '';
    const defaultVal = defaults[key] as string | null | undefined;
    const isCustom = overriddenFields.has(key);
    return (
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <label className="text-xs text-bambu-gray font-medium">{label}</label>
          {isCustom && !disabled && (
            <button
              type="button"
              onClick={() => setField(key, null)}
              className="text-[10px] text-bambu-green hover:underline shrink-0"
              title={t('inventory.materialProperties.resetField')}
            >
              {t('inventory.materialProperties.custom')}
            </button>
          )}
        </div>
        <input
          type="text"
          disabled={disabled}
          value={overrideVal}
          placeholder={defaultVal ?? '—'}
          onChange={(e) => setField(key, (e.target.value || null) as never)}
          className={fieldInputClass(key)}
        />
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Matched TDS Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-bambu-dark border border-bambu-dark-tertiary">
        <div className="flex items-start gap-2 text-xs text-bambu-gray">
          <Info className="w-4 h-4 text-bambu-green shrink-0 mt-0.5" />
          <div>
            {matchedLabel ? (
              <>
                <span className="text-white font-medium">
                  {t('inventory.materialProperties.matchedDatasheet')}: {matchedLabel}
                </span>
                {defaults.source && <span className="ml-1.5 opacity-80">({defaults.source})</span>}
                <p className="mt-0.5 opacity-80">{t('inventory.materialProperties.overrideHint')}</p>
              </>
            ) : (
              <>
                <span className="text-white font-medium">{t('inventory.materialProperties.noDefaultDatasheet')}</span>
                <p className="mt-0.5 opacity-80">{t('inventory.materialProperties.overrideHint')}</p>
              </>
            )}
          </div>
        </div>
        {overrideCount > 0 && !disabled && (
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-bambu-dark-tertiary text-bambu-gray hover:text-white transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('inventory.materialProperties.resetAll', { count: overrideCount })}
          </button>
        )}
      </div>

      {/* Thermal & Dimensional */}
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-bambu-gray uppercase tracking-wide mb-3">
          <Flame className="w-3.5 h-3.5 text-orange-400" />
          {t('inventory.materialProperties.sectionThermal')}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {renderNumberField('hdt_045_mpa_c', t('inventory.materialProperties.hdt'), '°C', '1')}
          {renderNumberField('vicat_softening_c', t('inventory.materialProperties.vicat'), '°C', '1')}
          {renderNumberField('glass_transition_c', 'Tg', '°C', '1')}
          {renderNumberField('max_continuous_temp_c', t('inventory.materialProperties.maxContinuous'), '°C', '1')}
          {renderNumberField('creep_onset_c', t('inventory.materialProperties.creepOnset'), '°C', '1')}
          {renderNumberField('density_g_cm3', t('inventory.materialProperties.density'), 'g/cm³', '0.01')}
          {renderNumberField('shrinkage_pct_min', t('inventory.materialProperties.shrinkageMin'), '%', '0.1')}
          {renderNumberField('shrinkage_pct_max', t('inventory.materialProperties.shrinkageMax'), '%', '0.1')}
        </div>
      </div>

      {/* Mechanical */}
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-bambu-gray uppercase tracking-wide mb-3">
          <Dumbbell className="w-3.5 h-3.5 text-blue-400" />
          {t('inventory.materialProperties.sectionMechanical')}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {renderNumberField('tensile_strength_mpa', t('inventory.materialProperties.tensile'), 'MPa', '0.5')}
          {renderNumberField('elongation_at_break_pct', t('inventory.materialProperties.elongation'), '%', '0.5')}
          {renderNumberField('flexural_strength_mpa', t('inventory.materialProperties.flexuralStrength'), 'MPa', '0.5')}
          {renderNumberField('flexural_modulus_mpa', t('inventory.materialProperties.flexuralModulus'), 'MPa', '10')}
          {renderNumberField('impact_charpy_kj_m2', t('inventory.materialProperties.impactCharpy'), 'kJ/m²', '0.5')}
          {renderNumberField('impact_notched_kj_m2', t('inventory.materialProperties.impactNotched'), 'kJ/m²', '0.5')}
          {renderNumberField('z_strength_ratio', t('inventory.materialProperties.zStrengthRatio'), 'Z/XY', '0.02')}
          {renderSelectField<MaterialRatingLevel>('layer_adhesion', t('inventory.materialProperties.layerAdhesion'), RATING_OPTIONS)}
          {renderSelectField<MaterialRatingLevel>('snap_fit_rating', t('inventory.materialProperties.snapFit'), RATING_OPTIONS)}
        </div>
      </div>

      {/* Environment, Drying & Printing */}
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-bambu-gray uppercase tracking-wide mb-3">
          <ShieldCheck className="w-3.5 h-3.5 text-bambu-green" />
          {t('inventory.materialProperties.sectionEnvironment')}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          {renderSelectField<MaterialRatingLevel>('uv_resistance', t('inventory.materialProperties.uvResistance'), RATING_OPTIONS)}
          {renderSelectField<MaterialMoistureLevel>('moisture_sensitivity', t('inventory.materialProperties.moisture'), MOISTURE_OPTIONS)}
          {renderSelectField<MaterialEnclosureLevel>('enclosure_required', t('inventory.materialProperties.enclosure'), ENCLOSURE_OPTIONS)}
          {renderSelectField<MaterialFumesLevel>('fumes_level', t('inventory.materialProperties.fumes'), FUMES_OPTIONS)}
          {renderNumberField('drying_temp_c', t('inventory.materialProperties.dryingTemp'), '°C', '1')}
          {renderNumberField('drying_hours', t('inventory.materialProperties.dryingHours'), 'h', '0.5')}
          {renderNumberField('bed_temp_min_c', t('inventory.materialProperties.bedTempMin'), '°C', '1')}
          {renderNumberField('bed_temp_max_c', t('inventory.materialProperties.bedTempMax'), '°C', '1')}
          {renderNumberField('max_volumetric_flow_mm3_s', t('inventory.materialProperties.maxFlow'), 'mm³/s', '0.5')}
          {renderNumberField('min_nozzle_mm', t('inventory.materialProperties.minNozzle'), 'mm', '0.1')}
          {renderNumberField('max_overhang_deg', t('inventory.materialProperties.maxOverhang'), '°', '1')}
          {renderNumberField('xy_hole_comp_mm', t('inventory.materialProperties.xyHoleComp'), 'mm', '0.01')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {renderTextField('ul94_rating', t('inventory.materialProperties.ul94'))}
          {renderTextField('brim_recommendation', t('inventory.materialProperties.brimRule'))}
          {renderTextField('aux_fan_recommendation', t('inventory.materialProperties.auxFan'))}
          {renderTextField('chemical_resistance', t('inventory.materialProperties.chemicalResistance'))}
          {renderTextField('post_processing', t('inventory.materialProperties.postProcessing'))}
          {renderTextField('source', t('inventory.materialProperties.source'))}
          {renderTextField('best_for', t('inventory.materialProperties.bestFor'))}
          {renderTextField('avoid', t('inventory.materialProperties.avoid'))}
        </div>
      </div>
    </div>
  );
}
