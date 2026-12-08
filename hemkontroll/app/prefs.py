"""Användarens egna val: favoriter, dolda enheter, egna namn, rumsordning och tema."""
from __future__ import annotations

import json
import logging
import os
import tempfile

_LOG = logging.getLogger(__name__)

DEFAULTS: dict = {
    "favorites": [],    # entity_id i visningsordning
    "hidden": [],       # entity_id som inte visas
    "names": {},        # entity_id -> eget namn
    "area_order": [],   # area_id i visningsordning
    "accent": "amber",  # färgtema
    "title": "Hemmet",
}
ACCENTS = {"amber", "blue", "green", "pink", "violet", "teal"}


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
