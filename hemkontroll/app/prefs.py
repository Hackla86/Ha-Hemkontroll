"""Användarens egna val: favoriter, dolda enheter, egna namn, rumsordning och tema."""
from __future__ import annotations

import json
import logging
import os
import re
import tempfile

_LOG = logging.getLogger(__name__)

DEFAULTS: dict = {
    "favorites": [],    # entity_id i visningsordning
    "hidden": [],       # entity_id som inte visas
    "names": {},        # entity_id -> eget namn
    "area_order": [],   # area_id i visningsordning
    "accent": "amber",  # färgtema
    "title": "Hemmet",
    "pages": [],        # egna sidor: [{id, title, icon, sections: [{id, title, kind, items: [{id, size}]}]}]
    "start_page": "",   # "" = översikten, annars id på en egen sida
    "show_rooms": True,       # visa rumslistan i menyn
    "show_categories": True,  # visa kategorilistan i menyn
    "widgets": {},      # wid -> {type, title, ...inställningar}; refereras från sidor som "w:<wid>"
    "modules": {},      # system som användaren har: modul -> bool (saknas = på)
    "home": {"sections": [], "show": {}},  # översiktens egna sektioner + vilka standarddelar som visas
    "alerts": [],       # påminnelser/varningar som visas som band högst upp
    "theme": "dark",    # dark | light | auto
}
HOME_BLOCKS = ("hero", "chips", "scenes", "favorites", "rooms", "loose")
THEMES = {"dark", "light", "auto"}
ALERT_OPS = {"lt", "gt", "eq", "ne", "on", "off"}
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
MODULES = ("tank", "boiler", "weather", "camera", "energy", "groups")
WIDGET_TYPES = {"tank", "boiler", "weather", "camera", "energy", "group", "gauge", "graph", "clock",
                "price", "heatroom", "buttons"}
CFG_KEY_RE = re.compile(r"^[a-z_]{1,20}$")
ACCENTS = {"amber", "blue", "green", "pink", "violet", "teal"}
ID_RE = re.compile(r"^[a-z0-9_-]{1,40}$")
ICON_RE = re.compile(r"^[a-z]{1,20}$")
SIZES = {"small", "normal", "wide", "big", "tall", "full"}
SECTION_KINDS = {"entities", "rooms"}


def _title(value, fallback: str) -> str:
    return (value.strip()[:40] if isinstance(value, str) else "") or fallback


def _sections(value) -> list[dict]:
    sections, sec_ids = [], set()
    for sec in (value or [])[:40]:
        if not isinstance(sec, dict) or not isinstance(sec.get("id"), str) or not ID_RE.match(sec["id"]) \
                or sec["id"] in sec_ids:
            raise ValueError("ogiltigt sektions-id")
        sec_ids.add(sec["id"])
        kind = sec.get("kind") if sec.get("kind") in SECTION_KINDS else "entities"
        items, seen = [], set()
        for it in (sec.get("items") or [])[:300]:
            if isinstance(it, str):
                it = {"id": it}
            if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not it["id"] or it["id"] in seen:
                continue
            seen.add(it["id"])
            items.append({"id": it["id"][:255], "size": it.get("size") if it.get("size") in SIZES else "normal"})
        sections.append({"id": sec["id"], "title": sec.get("title", "").strip()[:40] if isinstance(sec.get("title"), str) else "",
                         "kind": kind, "items": items})
    return sections


def _home(value) -> dict:
    if not isinstance(value, dict):
        raise ValueError("ska vara ett objekt")
    show = value.get("show") or {}
    if not isinstance(show, dict) or any(k not in HOME_BLOCKS or not isinstance(v, bool) for k, v in show.items()):
        raise ValueError("ogiltiga val för översikten")
    return {"sections": _sections(value.get("sections")), "show": dict(show)}


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) < 1e9 else None


def _alerts(value) -> list[dict]:
    if not isinstance(value, list):
        raise ValueError("ska vara en lista")
    out, ids = [], set()
    for a in value[:50]:
        if not isinstance(a, dict) or not isinstance(a.get("id"), str) or not ID_RE.match(a["id"]) or a["id"] in ids:
            raise ValueError("ogiltig påminnelse")
        ids.add(a["id"])
        kind = a.get("type") if a.get("type") in ("compare", "batteries") else "compare"
        val = a.get("value")
        out.append({
            "id": a["id"], "type": kind,
            "entity": a["entity"][:255] if isinstance(a.get("entity"), str) else "",
            "op": a.get("op") if a.get("op") in ALERT_OPS else "lt",
            "value": val[:60] if isinstance(val, str) else _num(val),
            "minutes": max(0, min(10080, _num(a.get("minutes")) or 0)),
            "from": a.get("from") if isinstance(a.get("from"), str) and TIME_RE.match(a["from"]) else "",
            "to": a.get("to") if isinstance(a.get("to"), str) and TIME_RE.match(a["to"]) else "",
            "text": a["text"].strip()[:80] if isinstance(a.get("text"), str) else "",
            "level": "info" if a.get("level") == "info" else "warn",
            "enabled": a.get("enabled") is not False,
        })
    return out


def alert_refs(prefs: dict) -> set[str]:
    return {a["entity"] for a in prefs.get("alerts") or [] if a.get("entity") and a.get("type") == "compare"}


def _pages(value) -> list[dict]:
    """Validerar egna sidor. Ogiltiga poster tas bort i stället för att hela sparningen nekas."""
    if not isinstance(value, list):
        raise ValueError("ska vara en lista")
    pages, page_ids = [], set()
    for p in value[:30]:
        if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not ID_RE.match(p["id"]):
            raise ValueError("ogiltigt sid-id")
        if p["id"] in page_ids:
            raise ValueError("samma sid-id två gånger")
        page_ids.add(p["id"])
        sections = _sections(p.get("sections"))
        icon = p.get("icon") if isinstance(p.get("icon"), str) and ICON_RE.match(p["icon"]) else "grid"
        pages.append({"id": p["id"], "title": _title(p.get("title"), "Namnlös sida"), "icon": icon, "sections": sections})
    return pages


def _widgets(value) -> dict:
    """Validerar widgetinställningar generellt: enkla värden och listor med strängar."""
    if not isinstance(value, dict):
        raise ValueError("ska vara ett objekt")
    out: dict[str, dict] = {}
    for wid, w in list(value.items())[:200]:
        if not isinstance(wid, str) or not ID_RE.match(wid) or not isinstance(w, dict):
            raise ValueError("ogiltig widget")
        if w.get("type") not in WIDGET_TYPES:
            raise ValueError("okänd widgettyp")
        clean: dict = {"type": w["type"], "title": w["title"].strip()[:40] if isinstance(w.get("title"), str) else ""}
        for k, v in w.items():
            if k in ("type", "title") or not isinstance(k, str) or not CFG_KEY_RE.match(k):
                continue
            if isinstance(v, bool) or v is None:
                clean[k] = v
            elif isinstance(v, (int, float)):
                if v != v or abs(v) > 1e9:  # NaN eller orimligt
                    continue
                clean[k] = v
            elif isinstance(v, str):
                clean[k] = v[:255]
            elif isinstance(v, list):
                clean[k] = [x[:255] for x in v if isinstance(x, str) and x][:60]
        out[wid] = clean
    return out


def widget_refs(prefs: dict) -> set[str]:
    """Alla entity_id som widgetarna använder (så att deras tillstånd skickas till webbläsaren)."""
    refs: set[str] = set()
    for w in (prefs.get("widgets") or {}).values():
        for k, v in w.items():
            if k in ("type", "title", "link"):
                continue
            for x in v if isinstance(v, list) else [v]:
                if isinstance(x, str):
                    x = x.split("|", 1)[0]  # knappar sparas som "entity|ikon|färg"
                    if "." in x and " " not in x:
                        refs.add(x)
    return refs


def _str_list(value, limit=2000) -> list[str]:
    if not isinstance(value, list):
        raise ValueError("ska vara en lista")
    out: list[str] = []
    for v in value:
        if isinstance(v, str) and v and v not in out:
            out.append(v[:255])
    return out[:limit]


class PrefsStore:
    def __init__(self, data_dir: str):
        self.path = os.path.join(data_dir, "prefs.json")
        os.makedirs(data_dir, exist_ok=True)
        self.values = json.loads(json.dumps(DEFAULTS))
        try:
            with open(self.path, encoding="utf-8") as fh:
                stored = json.load(fh)
            self.update(stored, save=False)
        except FileNotFoundError:
            pass
        except (OSError, ValueError) as err:
            _LOG.warning("Kunde inte läsa %s: %s", self.path, err)

    def update(self, changes: dict, save: bool = True) -> dict[str, str]:
        errors: dict[str, str] = {}
        new = dict(self.values)
        for key, value in changes.items():
            try:
                if key in ("favorites", "hidden", "area_order"):
                    new[key] = _str_list(value)
                elif key == "names":
                    if not isinstance(value, dict):
                        raise ValueError("ska vara ett objekt")
                    new[key] = {str(k)[:255]: str(v).strip()[:80] for k, v in value.items()
                                if isinstance(v, str) and v.strip()}
                elif key == "accent":
                    if value not in ACCENTS:
                        raise ValueError("okänt färgtema")
                    new[key] = value
                elif key == "pages":
                    new[key] = _pages(value)
                elif key == "start_page":
                    if not isinstance(value, str) or (value and not ID_RE.match(value)):
                        raise ValueError("ogiltig startsida")
                    new[key] = value
                elif key in ("show_rooms", "show_categories"):
                    if not isinstance(value, bool):
                        raise ValueError("ska vara sant eller falskt")
                    new[key] = value
                elif key == "widgets":
                    new[key] = _widgets(value)
                elif key == "modules":
                    if not isinstance(value, dict) or any(k not in MODULES or not isinstance(v, bool)
                                                          for k, v in value.items()):
                        raise ValueError("ogiltiga moduler")
                    new[key] = dict(value)
                elif key == "home":
                    new[key] = _home(value)
                elif key == "alerts":
                    new[key] = _alerts(value)
                elif key == "theme":
                    if value not in THEMES:
                        raise ValueError("okänt tema")
                    new[key] = value
                elif key == "title":
                    if not isinstance(value, str) or not value.strip():
                        raise ValueError("får inte vara tomt")
                    new[key] = value.strip()[:40]
                else:
                    errors[key] = "okänd inställning"
            except ValueError as err:
                errors[key] = str(err)
        if errors:
            return errors
        self.values = new
        if save:
            self._save()
        return {}

    def _save(self) -> None:
        d = os.path.dirname(self.path)
        fd, tmp = tempfile.mkstemp(dir=d, prefix=".prefs-")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(self.values, fh, ensure_ascii=False, indent=2)
        os.replace(tmp, self.path)
