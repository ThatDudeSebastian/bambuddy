"""Unit tests for built-in TDS material properties catalog, resolver, and spool schemas."""

from __future__ import annotations

from datetime import datetime

from backend.app.core.material_properties import MATERIAL_PROPERTY_CATALOG, resolve_material_properties
from backend.app.schemas.material_properties import (
    MaterialProperties,
    parse_material_properties_json,
    serialize_material_properties,
)
from backend.app.schemas.spool import SpoolCreate, SpoolResponse, SpoolUpdate


class TestMaterialPropertyResolver:
    def test_catalog_entries_are_unique_and_populated(self):
        keys = [e.key for e in MATERIAL_PROPERTY_CATALOG]
        assert len(keys) == len(set(keys))
        assert len(keys) >= 12
        for entry in MATERIAL_PROPERTY_CATALOG:
            assert entry.properties.density_g_cm3 is not None
            assert entry.properties.hdt_045_mpa_c is not None
            assert entry.properties.tensile_strength_mpa is not None
            assert entry.properties.max_volumetric_flow_mm3_s is not None
            assert entry.properties.ams_compatible is not None
            assert entry.properties.abrasive is not None
            assert entry.properties.ul94_rating is not None

    def test_exact_brand_subtype_match_esun_epla_lite(self):
        res = resolve_material_properties(material="PLA", subtype="ePLA-Lite", brand="eSUN")
        assert res.matched_key == "pla:epla-lite"
        assert res.resolved.tensile_strength_mpa == 58.0
        assert res.resolved.hdt_045_mpa_c == 53
        assert res.overridden_fields == []

    def test_subtype_match_petg_hf(self):
        res = resolve_material_properties(material="PETG", subtype="HF", brand="Bambu Lab")
        assert res.matched_key == "petg:hf"
        assert res.resolved.hdt_045_mpa_c == 69
        assert res.resolved.drying_mandatory is True
        assert res.resolved.density_g_cm3 == 1.28

    def test_subtype_match_pla_matte(self):
        res = resolve_material_properties(material="PLA", subtype="Matte", brand="Bambu Lab")
        assert res.matched_key == "pla:matte"
        assert res.resolved.density_g_cm3 == 1.32
        assert res.resolved.tensile_strength_mpa == 32.0

    def test_base_material_match_asa_basic(self):
        res = resolve_material_properties(material="ASA", subtype="Basic", brand="unbekannt")
        assert res.matched_key == "asa"
        assert res.resolved.hdt_045_mpa_c == 100
        assert res.resolved.uv_resistance == "excellent"
        assert res.resolved.enclosure_required == "required"

    def test_overrides_merge_on_top_of_defaults(self):
        res = resolve_material_properties(
            material="ASA",
            subtype="Basic",
            brand="Generic",
            overrides={"hdt_045_mpa_c": 104, "tensile_strength_mpa": 47.5},
        )
        assert res.defaults.hdt_045_mpa_c == 100
        assert res.resolved.hdt_045_mpa_c == 104
        assert res.resolved.tensile_strength_mpa == 47.5
        assert res.resolved.uv_resistance == "excellent"
        assert res.overridden_fields == ["hdt_045_mpa_c", "tensile_strength_mpa"]

    def test_unknown_material_returns_empty_defaults(self):
        res = resolve_material_properties(material="Unobtainium")
        assert res.matched_key is None
        assert res.resolved.hdt_045_mpa_c is None


class TestMaterialPropertySerializationAndSpoolSchemas:
    def test_serialize_strips_empty_and_null_fields(self):
        assert serialize_material_properties({}) is None
        assert serialize_material_properties({"hdt_045_mpa_c": None, "best_for": "   "}) is None
        serialized = serialize_material_properties({"hdt_045_mpa_c": 102, "uv_resistance": "excellent"})
        assert serialized is not None
        assert parse_material_properties_json(serialized) == {
            "hdt_045_mpa_c": 102,
            "uv_resistance": "excellent",
        }

    def test_spool_create_and_update_validate_material_properties(self):
        sc = SpoolCreate(material="ASA", material_properties=MaterialProperties(hdt_045_mpa_c=103))
        assert sc.material_properties is not None
        assert sc.material_properties.hdt_045_mpa_c == 103

        su = SpoolUpdate(material_properties={"tensile_strength_mpa": 44.0})
        assert su.material_properties is not None
        assert su.material_properties.tensile_strength_mpa == 44.0

        su_clear = SpoolUpdate(material_properties={})
        assert su_clear.material_properties is None

    def test_spool_response_deserializes_json_string_from_orm(self):
        now = datetime.utcnow()
        resp = SpoolResponse.model_validate(
            {
                "id": 1,
                "material": "ASA",
                "material_properties": '{"hdt_045_mpa_c":101,"density_g_cm3":1.08}',
                "created_at": now,
                "updated_at": now,
            }
        )
        assert resp.material_properties is not None
        assert resp.material_properties.hdt_045_mpa_c == 101
        assert resp.material_properties.density_g_cm3 == 1.08
