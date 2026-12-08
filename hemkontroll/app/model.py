"""Bygger kontrollpanelens bild av huset ur HA:s register och tillstånd.

Ren logik utan I/O, så att den går att enhetstesta.
"""
from __future__ import annotations

# Kategorier i den ordning de visas. Varje domän hör till exakt en kategori.
CATEGORIES: list[dict] = [
    {"id": "light", "name": "Belysning", "icon": "bulb", "domains": ["light"]},
    {"id": "climate", "name": "Klimat", "icon": "thermo",
     "domains": ["climate", "fan", "humidifier", "water_heater"]},
    {"id": "cover", "name": "Persienner & portar", "icon": "blinds", "domains": ["cover"]},
    {"id": "switch", "name": "Uttag & brytare", "icon": "plug",
     "domains": ["switch", "input_boolean"]},
    {"id": "media", "name": "Media", "icon": "speaker", "domains": ["media_player"]},
    {"id": "security", "name": "Lås & säkerhet", "icon": "lock",
     "domains": ["lock", "alarm_control_panel", "camera"]},
    {"id": "vacuum", "name": "Städning", "icon": "robot", "domains": ["vacuum", "lawn_mower"]},
    {"id": "scene", "name": "Scener & skript", "icon": "sparkle",
     "domains": ["scene", "script", "button", "input_button"]},
    {"id": "control", "name": "Reglage", "icon": "sliders",
     "domains": ["number", "input_number", "select", "input_select"]},
    {"id": "sensor", "name": "Sensorer", "icon": "gauge", "domains": ["sensor", "binary_sensor"]},
]
DOMAIN_CATEGORY = {d: c["id"] for c in CATEGORIES for d in c["domains"]}

# Tjänster som GUI:t får anropa, per domän. Allt annat nekas.
ALLOWED_SERVICES: dict[str, set[str]] = {
    "light": {"turn_on", "turn_off", "toggle"},
    "switch": {"turn_on", "turn_off", "toggle"},
    "input_boolean": {"turn_on", "turn_off", "toggle"},
    "fan": {"turn_on", "turn_off", "toggle", "set_percentage", "oscillate", "set_preset_mode"},
    "humidifier": {"turn_on", "turn_off", "toggle", "set_humidity", "set_mode"},
    "water_heater": {"set_temperature", "set_operation_mode", "turn_on", "turn_off"},
    "climate": {"set_temperature", "set_hvac_mode", "set_preset_mode", "set_fan_mode", "turn_on", "turn_off"},
    "cover": {"open_cover", "close_cover", "stop_cover", "set_cover_position", "toggle"},
    "media_player": {"media_play_pause", "media_play", "media_pause", "media_stop", "media_next_track",
                     "media_previous_track", "volume_set", "volume_mute", "turn_on", "turn_off",
                     "toggle", "select_source"},
    "lock": {"lock", "unlock", "open"},
    "scene": {"turn_on"},
    "script": {"turn_on"},
    "button": {"press"},
    "input_button": {"press"},
    "vacuum": {"start", "pause", "stop", "return_to_base", "locate"},
    "lawn_mower": {"start_mowing", "pause", "dock"},
    "number": {"set_value"},
    "input_number": {"set_value"},
    "select": {"select_option"},
    "input_select": {"select_option"},
}

# Domäner som har en egen ruta men aldrig listas som "enhet" (visas på översikten).
SPECIAL_DOMAINS = {"weather"}


def service_allowed(domain: str, service: str, data: dict) -> str | None:
    """Returnerar ett felmeddelande, eller None om anropet är tillåtet."""
    if service not in ALLOWED_SERVICES.get(domain, set()):
        return f"Tjänsten {domain}.{service} är inte tillåten"
    ids = data.get("entity_id")
    if isinstance(ids, str):
        ids = [ids]
    if not ids or not isinstance(ids, list):
        return "entity_id saknas"
    for eid in ids:
        if not isinstance(eid, str) or eid.split(".", 1)[0] != domain:
            return f"{eid} hör inte till domänen {domain}"
    return None


def _entity_name(eid: str, reg: dict | None, device: dict | None, state: dict | None) -> str:
    attrs = (state or {}).get("attributes") or {}
    if reg and reg.get("name"):
        return reg["name"]
    if attrs.get("friendly_name"):
        return attrs["friendly_name"]
    if reg and reg.get("has_entity_name"):
        dev_name = (device or {}).get("name_by_user") or (device or {}).get("name") or ""
        own = reg.get("original_name")
        return f"{dev_name} {own}".strip() if own else dev_name or eid
    return (reg or {}).get("original_name") or eid.split(".", 1)[1].replace("_", " ").capitalize()


def build_model(areas: list[dict], floors: list[dict], devices: list[dict],
                entity_reg: list[dict], states: dict[str, dict], prefs: dict | None = None) -> dict:
    """Returnerar {floors, areas, entities, categories} för GUI:t.

    entities: {entity_id: {name, domain, category, area, device_class}}
    Dolda/avstängda entiteter och konfig-/diagnostikentiteter tas bort.
    """
    prefs = prefs or {}
    names = prefs.get("names") or {}
    dev_by_id = {d["id"]: d for d in devices if d.get("id")}
    reg_by_eid = {r["entity_id"]: r for r in entity_reg if r.get("entity_id")}

    entities: dict[str, dict] = {}
    weather: list[str] = []
    for eid, state in states.items():
        domain = eid.split(".", 1)[0]
        reg = reg_by_eid.get(eid)
        if reg and (reg.get("hidden_by") or reg.get("disabled_by") or reg.get("entity_category")):
            continue
        if domain in SPECIAL_DOMAINS:
            weather.append(eid)
            continue
        cat = DOMAIN_CATEGORY.get(domain)
        if cat is None:
            continue
        device = dev_by_id.get((reg or {}).get("device_id"))
        area = (reg or {}).get("area_id") or (device or {}).get("area_id")
        attrs = state.get("attributes") or {}
        entities[eid] = {
            "name": names.get(eid) or _entity_name(eid, reg, device, state),
            "domain": domain,
            "category": cat,
            "area": area,
            "device_class": attrs.get("device_class") or (reg or {}).get("original_device_class"),
            "device": (device or {}).get("name_by_user") or (device or {}).get("name"),
        }

    used_areas = {e["area"] for e in entities.values() if e["area"]}
    area_list = [
        {"id": a["area_id"], "name": a.get("name") or a["area_id"], "icon": a.get("icon"),
         "floor": a.get("floor_id"), "picture": a.get("picture")}
        for a in areas if a.get("area_id") in used_areas
    ]
    order = {aid: i for i, aid in enumerate(prefs.get("area_order") or [])}
    area_list.sort(key=lambda a: (order.get(a["id"], 10_000), a["name"].lower()))
    known = {a["id"] for a in area_list}
    for e in entities.values():
        if e["area"] not in known:
            e["area"] = None

    floor_list = [
        {"id": f["floor_id"], "name": f.get("name") or f["floor_id"], "level": f.get("level")}
        for f in floors if f.get("floor_id")
    ]
    floor_list.sort(key=lambda f: (f["level"] if isinstance(f["level"], int) else 999, f["name"].lower()))

    present = {e["category"] for e in entities.values()}
    cats = [{k: c[k] for k in ("id", "name", "icon")} for c in CATEGORIES if c["id"] in present]
    return {"floors": floor_list, "areas": area_list, "entities": entities,
            "categories": cats, "weather": sorted(weather)}
