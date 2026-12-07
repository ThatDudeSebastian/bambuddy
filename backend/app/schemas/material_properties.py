"""Pydantic schemas for filament engineering & thermal material properties (TDS)."""

from __future__ import annotations

import json
from typing import Any, Literal

from pydantic import BaseModel, Field

RatingLevel = Literal["poor", "low", "fair", "moderate", "good", "very_good", "excellent"]
MoistureLevel = Literal["low", "low_medium", "medium", "high", "very_high"]
EnclosureLevel = Literal["open", "optional", "recommended", "required"]
FumesLevel = Literal["minimal", "moderate", "high"]


class MaterialProperties(BaseModel):
    """Technical Data Sheet (TDS) engineering properties for a filament or spool.

    Every field is optional so a spool can store only its per-spool overrides
    on top of the built-in TDS defaults for its ``(brand, material, subtype)``.
    """

    # Mechanical (typical XY printed values)
    tensile_strength_mpa: float | None = Field(default=None, ge=0, le=500)
    elongation_at_break_pct: float | None = Field(default=None, ge=0, le=2000)
    flexural_strength_mpa: float | None = Field(default=None, ge=0, le=500)
    flexural_modulus_mpa: float | None = Field(default=None, ge=0, le=50000)
    impact_charpy_kj_m2: float | None = Field(default=None, ge=0, le=500)
    impact_notched_kj_m2: float | None = Field(default=None, ge=0, le=500)
    z_strength_ratio: float | None = Field(default=None, gt=0, le=1.2)
    layer_adhesion: RatingLevel | None = None
    snap_fit_rating: RatingLevel | None = None

    # Thermal & dimensional
    density_g_cm3: float | None = Field(default=None, gt=0, le=10)
    glass_transition_c: int | None = Field(default=None, ge=-100, le=400)
    hdt_045_mpa_c: int | None = Field(default=None, ge=-50, le=400)
    vicat_softening_c: int | None = Field(default=None, ge=-50, le=400)
    max_continuous_temp_c: int | None = Field(default=None, ge=-50, le=400)
    creep_onset_c: int | None = Field(default=None, ge=-50, le=400)
    shrinkage_pct_min: float | None = Field(default=None, ge=0, le=15)
    shrinkage_pct_max: float | None = Field(default=None, ge=0, le=15)

    # Environment, drying & printer guidance
    uv_resistance: RatingLevel | None = None
    chemical_resistance: str | None = Field(default=None, max_length=200)
    moisture_sensitivity: MoistureLevel | None = None
    drying_temp_c: int | None = Field(default=None, ge=20, le=180)
    drying_hours: float | None = Field(default=None, gt=0, le=48)
    drying_mandatory: bool | None = None
    bed_temp_min_c: int | None = Field(default=None, ge=0, le=200)
    bed_temp_max_c: int | None = Field(default=None, ge=0, le=200)
    enclosure_required: EnclosureLevel | None = None
    aux_fan_recommendation: str | None = Field(default=None, max_length=120)
    max_overhang_deg: int | None = Field(default=None, ge=15, le=85)
    xy_hole_comp_mm: float | None = Field(default=None, ge=-0.5, le=0.5)
    brim_recommendation: str | None = Field(default=None, max_length=160)
    fumes_level: FumesLevel | None = None
    max_volumetric_flow_mm3_s: float | None = Field(default=None, gt=0, le=120)
    ams_compatible: bool | None = None
    abrasive: bool | None = None
    min_nozzle_mm: float | None = Field(default=None, ge=0.2, le=1.2)
    ul94_rating: str | None = Field(default=None, max_length=32)
    support_interfaces: list[str] | None = None
    post_processing: str | None = Field(default=None, max_length=200)
    best_for: str | None = Field(default=None, max_length=300)
    avoid: str | None = Field(default=None, max_length=300)
    source: str | None = Field(default=None, max_length=120)

    def non_empty_dict(self) -> dict[str, Any]:
        """Return only fields explicitly set to a non-null, non-blank value."""
        out: dict[str, Any] = {}
        for k, v in self.model_dump().items():
            if v is None:
                continue
            if isinstance(v, str):
                trimmed = v.strip()
                if not trimmed:
                    continue
                out[k] = trimmed
            elif isinstance(v, list):
                cleaned_list = [str(item).strip() for item in v if str(item).strip()]
                if not cleaned_list:
                    continue
                out[k] = cleaned_list
            else:
                out[k] = v
        return out


def parse_material_properties_json(raw: Any) -> dict[str, Any] | None:
    """Parse a JSON string (or dict / MaterialProperties) into a clean dict or None."""
    if raw is None:
        return None
    if isinstance(raw, MaterialProperties):
        cleaned = raw.non_empty_dict()
        return cleaned or None
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return None
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError:
            return None
        if not isinstance(parsed, dict):
            return None
        raw = parsed
    if isinstance(raw, dict):
        # Drop unknown keys defensively when reading legacy/corrupted DB rows
        valid_keys = set(MaterialProperties.model_fields.keys())
        filtered = {k: v for k, v in raw.items() if k in valid_keys and v is not None}
        if not filtered:
            return None
        validated = MaterialProperties.model_validate(filtered)
        cleaned = validated.non_empty_dict()
        return cleaned or None
    return None


def serialize_material_properties(value: MaterialProperties | dict[str, Any] | str | None) -> str | None:
    """Serialize validated material property overrides to compact JSON, or None if empty."""
    parsed = parse_material_properties_json(value)
    if not parsed:
        return None
    return json.dumps(parsed, ensure_ascii=False, separators=(",", ":"))


class MaterialPropertyCatalogEntry(BaseModel):
    """One built-in TDS profile in the material properties catalog."""

    key: str
    material: str
    subtype: str | None = None
    brand: str | None = None
    label: str
    properties: MaterialProperties


class MaterialPropertyCatalogResponse(BaseModel):
    """All built-in TDS material property profiles."""

    entries: list[MaterialPropertyCatalogEntry]


class ResolvedMaterialPropertiesResponse(BaseModel):
    """Resolved TDS properties for a `(brand, material, subtype)` + optional overrides."""

    matched_key: str | None = None
    matched_label: str | None = None
    defaults: MaterialProperties
    overrides: MaterialProperties | None = None
    resolved: MaterialProperties
    overridden_fields: list[str] = Field(default_factory=list)
