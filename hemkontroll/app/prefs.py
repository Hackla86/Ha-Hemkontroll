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
}
ACCENTS = {"amber", "blue", "green", "pink", "violet", "teal"}
ID_RE = re.compile(r"^[a-z0-9_-]{1,40}$")
ICON_RE = re.compile(r"^[a-z]{1,20}$")
SIZES = {"small", "normal", "wide", "big"}
SECTION_KINDS = {"entities", "rooms"}


def _title(value, fallback: str) -> str:
    return (value.strip()[:40] if isinstance(value, str) else "") or fallback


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
        sections, sec_ids = [], set()
        for sec in (p.get("sections") or [])[:40]:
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
        icon = p.get("icon") if isinstance(p.get("icon"), str) and ICON_RE.match(p["icon"]) else "grid"
        pages.append({"id": p["id"], "title": _title(p.get("title"), "Namnlös sida"), "icon": icon, "sections": sections})
    return pages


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
