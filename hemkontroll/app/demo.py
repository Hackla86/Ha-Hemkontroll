"""Simulerat hus för demo och tester (DEMO=1)."""
from __future__ import annotations

import asyncio
import math
import random
import time
from datetime import datetime, timezone

from .ha_link import BaseLink, HAError

FLOORS = [("bv", "Bottenvåning", 0), ("ov", "Övervåning", 1), ("ute", "Ute", 2)]
AREAS = [
    ("hall", "Hall", "bv", "mdi:door"), ("kok", "Kök", "bv", "mdi:stove"),
    ("vardagsrum", "Vardagsrum", "bv", "mdi:sofa"), ("kontor", "Kontor", "bv", "mdi:desk"),
    ("sovrum", "Sovrum", "ov", "mdi:bed"), ("barnrum", "Barnrum", "ov", "mdi:teddy-bear"),
    ("badrum", "Badrum", "ov", "mdi:shower"), ("garage", "Garage", "ute", "mdi:garage"),
    ("tradgard", "Trädgård", "ute", "mdi:flower"), ("pannrum", "Pannrum", "bv", "mdi:fire"),
]


def _temp(name):
    return {"friendly_name": name, "unit_of_measurement": "°C", "device_class": "temperature",
            "state_class": "measurement"}

COLOR_MODES_FULL = ["color_temp", "hs"]


def _light(name, on, bri=200, color=False, rgb=(255, 180, 107)):
    attrs = {"friendly_name": name, "supported_color_modes": COLOR_MODES_FULL if color else ["brightness"],
             "min_color_temp_kelvin": 2200, "max_color_temp_kelvin": 6500}
    if on:
        attrs.update(brightness=bri, color_mode="hs" if color else "brightness")
        if color:
            attrs.update(rgb_color=list(rgb), color_temp_kelvin=2700)
    return "on" if on else "off", attrs


ENTITIES = [
    # (entity_id, area, state, attrs)
    ("light.hall_tak", "hall", *_light("Hall Taklampa", True, 150)),
    ("lock.ytterdorr", "hall", "locked", {"friendly_name": "Ytterdörr"}),
    ("binary_sensor.ytterdorr_kontakt", "hall", "off", {"friendly_name": "Ytterdörr", "device_class": "door"}),
    ("camera.entre", "hall", "idle", {"friendly_name": "Entrékamera"}),
    ("light.kok_tak", "kok", *_light("Kök Taklampa", True, 255)),
    ("light.kok_bank", "kok", *_light("Kök Bänkbelysning", True, 120, True, (255, 200, 140))),
    ("light.kok_fonster", "kok", *_light("Kök Fönsterlampa", False)),
    ("switch.kaffebryggare", "kok", "off", {"friendly_name": "Kaffebryggare"}),
    ("sensor.kok_temperatur", "kok", "21.8", {"friendly_name": "Kök Temperatur", "unit_of_measurement": "°C",
                                              "device_class": "temperature", "state_class": "measurement"}),
    ("light.vardagsrum_tak", "vardagsrum", *_light("Vardagsrum Taklampa", False, color=True)),
    ("light.vardagsrum_golv", "vardagsrum", *_light("Vardagsrum Golvlampa", True, 90, True, (255, 147, 41))),
    ("light.vardagsrum_tv", "vardagsrum", *_light("Vardagsrum TV-belysning", True, 60, True, (120, 90, 255))),
    ("media_player.vardagsrum", "vardagsrum", "playing", {
        "friendly_name": "Vardagsrum Högtalare", "volume_level": 0.32, "is_volume_muted": False,
        "media_title": "Vem kan segla förutan vind", "media_artist": "Folkvisa", "source": "Spotify",
        "source_list": ["Spotify", "Radio", "TV"], "supported_features": 0b1110111100111111}),
    ("cover.vardagsrum_persienn", "vardagsrum", "open", {"friendly_name": "Vardagsrum Persienn",
                                                         "current_position": 100, "supported_features": 15}),
    ("climate.vardagsrum", "vardagsrum", "heat", {
        "friendly_name": "Vardagsrum Värmepump", "current_temperature": 21.4, "temperature": 22,
        "hvac_modes": ["off", "heat", "cool", "auto"], "min_temp": 16, "max_temp": 28,
        "target_temp_step": 0.5, "hvac_action": "heating", "preset_modes": ["none", "eco", "away"],
        "preset_mode": "none"}),
    ("sensor.vardagsrum_temperatur", "vardagsrum", "21.4", {"friendly_name": "Vardagsrum Temperatur",
                                                            "unit_of_measurement": "°C", "device_class": "temperature",
                                                            "state_class": "measurement"}),
    ("sensor.vardagsrum_luftfuktighet", "vardagsrum", "38", {"friendly_name": "Vardagsrum Luftfuktighet",
                                                             "unit_of_measurement": "%", "device_class": "humidity",
                                                             "state_class": "measurement"}),
    ("scene.mysbelysning", "vardagsrum", "2026-12-07T19:00:00+00:00", {"friendly_name": "Mysbelysning"}),
    ("scene.filmkvall", "vardagsrum", "unknown", {"friendly_name": "Filmkväll"}),
    ("light.kontor_skrivbord", "kontor", *_light("Kontor Skrivbordslampa", False)),
    ("switch.kontor_skarm", "kontor", "on", {"friendly_name": "Kontor Skärm"}),
    ("sensor.kontor_co2", "kontor", "812", {"friendly_name": "Kontor Koldioxid", "unit_of_measurement": "ppm",
                                            "device_class": "carbon_dioxide", "state_class": "measurement"}),
    ("light.sovrum_tak", "sovrum", *_light("Sovrum Taklampa", False)),
    ("light.sovrum_sanglampa", "sovrum", *_light("Sovrum Sänglampa", False, color=True)),
    ("cover.sovrum_rullgardin", "sovrum", "closed", {"friendly_name": "Sovrum Rullgardin",
                                                     "current_position": 0, "supported_features": 15}),
    ("sensor.sovrum_temperatur", "sovrum", "19.6", {"friendly_name": "Sovrum Temperatur",
                                                    "unit_of_measurement": "°C", "device_class": "temperature",
                                                    "state_class": "measurement"}),
    ("binary_sensor.sovrum_fonster", "sovrum", "on", {"friendly_name": "Sovrum Fönster", "device_class": "window"}),
    ("light.barnrum_tak", "barnrum", *_light("Barnrum Taklampa", False)),
    ("light.barnrum_nattlampa", "barnrum", *_light("Barnrum Nattlampa", True, 25, True, (255, 120, 200))),
    ("fan.barnrum_flakt", "barnrum", "off", {"friendly_name": "Barnrum Fläkt", "percentage": 0,
                                             "percentage_step": 25, "supported_features": 1}),
    ("light.badrum_spegel", "badrum", *_light("Badrum Spegelbelysning", False)),
    ("sensor.badrum_luftfuktighet", "badrum", "61", {"friendly_name": "Badrum Luftfuktighet",
                                                     "unit_of_measurement": "%", "device_class": "humidity",
                                                     "state_class": "measurement"}),
    ("switch.handdukstork", "badrum", "on", {"friendly_name": "Handdukstork"}),
    ("cover.garageport", "garage", "closed", {"friendly_name": "Garageport", "device_class": "garage",
                                              "supported_features": 3}),
    ("light.garage", "garage", *_light("Garage Belysning", False)),
    ("sensor.elbil_laddeffekt", "garage", "0", {"friendly_name": "Elbil Laddeffekt", "unit_of_measurement": "kW",
                                                "device_class": "power", "state_class": "measurement"}),
    ("light.tradgard_slinga", "tradgard", *_light("Trädgård Ljusslinga", True, 180)),
    ("switch.tradgard_pump", "tradgard", "off", {"friendly_name": "Trädgård Fontänpump"}),
    ("sensor.ute_temperatur", "tradgard", "-3.2", {"friendly_name": "Ute Temperatur", "unit_of_measurement": "°C",
                                                   "device_class": "temperature", "state_class": "measurement"}),
    ("binary_sensor.tradgard_rorelse", "tradgard", "off", {"friendly_name": "Trädgård Rörelse",
                                                           "device_class": "motion"}),
    ("vacuum.dammsugare", "vardagsrum", "docked", {"friendly_name": "Robotdammsugare", "battery_level": 100}),
    ("script.godnatt", None, "off", {"friendly_name": "Godnatt"}),
    ("input_boolean.semesterlage", None, "off", {"friendly_name": "Semesterläge"}),
    ("sensor.husets_effekt", None, "2.84", {"friendly_name": "Husets effekt", "unit_of_measurement": "kW",
                                            "device_class": "power", "state_class": "measurement"}),
    ("sensor.elpris", None, "1.42", {"friendly_name": "Elpris just nu", "unit_of_measurement": "kr/kWh",
                                     "state_class": "measurement",
                                     "today": [round(0.55 + 0.45 * math.sin((h - 3) / 24 * 6.28) ** 2 + (0.9 if h in (7, 8, 17, 18, 19) else 0), 2) for h in range(24)],
                                     "tomorrow": [round(0.4 + 0.35 * math.cos(h / 24 * 6.28) ** 2 + (0.7 if h in (8, 18) else 0), 2) for h in range(24)],
                                     "tomorrow_valid": True}),
    ("weather.hemma", None, "cloudy", {"friendly_name": "Hemma", "temperature": -3.2, "temperature_unit": "°C",
                                       "humidity": 86, "wind_speed": 4.1, "wind_speed_unit": "m/s"}),
    # Pannrum: ackumulatortank och pelletspanna
    ("sensor.ackumulator_topp", "pannrum", "78.4", _temp("Ackumulatortank Topp")),
    ("sensor.ackumulator_mitt", "pannrum", "63.1", _temp("Ackumulatortank Mitt")),
    ("sensor.ackumulator_botten", "pannrum", "41.7", _temp("Ackumulatortank Botten")),
    ("switch.elpatron", "pannrum", "off", {"friendly_name": "Elpatron"}),
    ("sensor.panna_temperatur", "pannrum", "81.6", _temp("Panna Temperatur")),
    ("sensor.panna_rokgas", "pannrum", "164", _temp("Panna Rökgas")),
    ("sensor.panna_framledning", "pannrum", "67.9", _temp("Panna Framledning")),
    ("sensor.panna_retur", "pannrum", "52.3", _temp("Panna Retur")),
    ("binary_sensor.panna_drift", "pannrum", "on", {"friendly_name": "Panna Drift", "device_class": "running"}),
    ("switch.laddpump", "pannrum", "on", {"friendly_name": "Laddpump"}),
    ("switch.radiatorpump", "pannrum", "on", {"friendly_name": "Radiatorpump"}),
    ("sensor.radiator_framledning", "pannrum", "46.2", _temp("Radiator Framledning")),
    ("sensor.radiator_retur", "pannrum", "36.8", _temp("Radiator Retur")),
    ("sensor.termometer_hall_batteri", "hall", "11", {"friendly_name": "Termometer hall batteri", "unit_of_measurement": "%",
                                                     "device_class": "battery"}),
    ("sensor.pellets_niva", "pannrum", "64", {"friendly_name": "Pelletsförråd", "unit_of_measurement": "%",
                                             "state_class": "measurement"}),
    # Energi
    ("sensor.solceller_effekt", None, "3.62", {"friendly_name": "Solceller effekt", "unit_of_measurement": "kW",
                                               "device_class": "power", "state_class": "measurement"}),
    ("sensor.batteri_laddning", None, "72", {"friendly_name": "Batteri laddning", "unit_of_measurement": "%",
                                             "device_class": "battery", "state_class": "measurement"}),
    ("sensor.batteri_effekt", None, "1.20", {"friendly_name": "Batteri effekt", "unit_of_measurement": "kW",
                                             "device_class": "power", "state_class": "measurement"}),
    ("sensor.elnat_effekt", None, "-0.42", {"friendly_name": "Elnät effekt", "unit_of_measurement": "kW",
                                            "device_class": "power", "state_class": "measurement"}),
    ("sensor.energistyrning_lage", None, "charge", {"friendly_name": "Energistyrning läge", "label": "Laddar batteriet",
                                                    "reason": "Billig timme – laddar inför kvällens topp"}),
    # Ska filtreras bort (diagnostik)
    ("sensor.kok_lampa_signal", "kok", "-61", {"friendly_name": "Kök Taklampa Signal",
                                               "unit_of_measurement": "dBm"}),
]

CAMERA_SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2b44"/>
<stop offset="1" stop-color="#0c111c"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/>
<rect x="250" y="120" width="140" height="220" rx="6" fill="#3a2a1e"/><circle cx="372" cy="235" r="6" fill="#c9a36b"/>
<rect x="0" y="330" width="640" height="30" fill="#222"/><circle cx="560" cy="70" r="28" fill="#f4f1d0" opacity=".8"/>
<text x="16" y="30" fill="#fff" font-family="monospace" font-size="16">ENTRÉ {time}</text></svg>"""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class DemoLink(BaseLink):
    def __init__(self, tick: float = 5.0):
        super().__init__()
        self._tick = tick
        self._task: asyncio.Task | None = None
        self.calls: list[tuple[str, str, dict]] = []
        self.floors = [{"floor_id": f, "name": n, "level": lvl} for f, n, lvl in FLOORS]
        self.areas = [{"area_id": a, "name": n, "floor_id": f, "icon": i} for a, n, f, i in AREAS]
        self.devices = []
        self.entity_reg = []
        now = _now_iso()
        for eid, area, state, attrs in ENTITIES:
            reg = {"entity_id": eid, "area_id": area, "device_id": None}
            if eid.endswith("_signal") or eid.endswith("_batteri"):
                reg["entity_category"] = "diagnostic"
            self.entity_reg.append(reg)
            self.states[eid] = {"entity_id": eid, "state": state, "attributes": dict(attrs),
                                "last_changed": now, "last_updated": now}
        self.config = {"location_name": "Hemma", "unit_system": {"temperature": "°C"}}

    async def start(self) -> None:
        self.connected = True
        self._task = asyncio.create_task(self._simulate())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()

    def _set(self, eid: str, state: str | None = None, **attrs) -> None:
        old = self.states[eid]
        new = {**old, "attributes": {**old["attributes"], **attrs}, "last_updated": _now_iso()}
        if state is not None and state != old["state"]:
            new["state"] = state
            new["last_changed"] = new["last_updated"]
        for k in [k for k, v in attrs.items() if v is None]:
            new["attributes"].pop(k, None)
        self.states[eid] = new
        self._emit("state", (eid, new))

    async def _simulate(self) -> None:
        while True:
            await asyncio.sleep(self._tick)
            for eid, amp in (("sensor.ackumulator_topp", 0.4), ("sensor.ackumulator_botten", 0.5),
                             ("sensor.panna_temperatur", 0.8), ("sensor.panna_rokgas", 4), ("sensor.solceller_effekt", 0.15)):
                v = float(self.states[eid]["state"]) + random.uniform(-amp, amp)
                self._set(eid, f"{max(0, v):.1f}" if "effekt" not in eid else f"{max(0, v):.2f}")
            for eid in ("sensor.husets_effekt", "sensor.kontor_co2", "sensor.vardagsrum_temperatur"):
                st = self.states[eid]
                v = float(st["state"])
                v = max(0.1, v + random.uniform(-0.05, 0.05) * (100 if "co2" in eid else 1 if "effekt" in eid else 0.4))
                self._set(eid, f"{v:.0f}" if "co2" in eid else f"{v:.2f}" if "effekt" in eid else f"{v:.1f}")

    async def call_service(self, domain: str, service: str, data: dict) -> None:
        self.calls.append((domain, service, data))
        ids = data["entity_id"]
        for eid in [ids] if isinstance(ids, str) else ids:
            if eid not in self.states:
                raise HAError(f"Okänd entitet {eid}")
            self._apply(eid, domain, service, data)

    def _apply(self, eid: str, domain: str, service: str, data: dict) -> None:  # noqa: C901
        st = self.states[eid]
        a = st["attributes"]
        on = st["state"] == "on"
        if domain == "light":
            if service == "toggle":
                service = "turn_off" if on else "turn_on"
            if service == "turn_off":
                self._set(eid, "off", brightness=None, rgb_color=None, color_mode=None)
                return
            bri = a.get("brightness") or 255
            if "brightness_pct" in data:
                bri = round(float(data["brightness_pct"]) * 2.55)
            if "brightness" in data:
                bri = int(data["brightness"])
            if bri <= 0:
                self._set(eid, "off", brightness=None, rgb_color=None, color_mode=None)
                return
            extra = {}
            color = "hs" in a.get("supported_color_modes", [])
            if color:
                extra["rgb_color"] = a.get("rgb_color") or [255, 180, 107]
                if "rgb_color" in data:
                    extra.update(rgb_color=list(data["rgb_color"]), color_mode="hs")
                if "hs_color" in data:
                    extra.update(rgb_color=_hs_to_rgb(*data["hs_color"]), color_mode="hs")
                if "color_temp_kelvin" in data:
                    k = int(data["color_temp_kelvin"])
                    extra.update(color_temp_kelvin=k, rgb_color=_kelvin_rgb(k), color_mode="color_temp")
            self._set(eid, "on", brightness=bri, color_mode=extra.pop("color_mode", a.get("color_mode") or
                                                                     ("hs" if color else "brightness")), **extra)
        elif domain in ("switch", "input_boolean", "fan"):
            if service == "toggle":
                service = "turn_off" if on else "turn_on"
            if service == "set_percentage":
                pct = int(data.get("percentage", 0))
                self._set(eid, "on" if pct else "off", percentage=pct)
            elif service in ("turn_on", "turn_off"):
                extra = {"percentage": (a.get("percentage") or 50) if service == "turn_on" else 0} \
                    if domain == "fan" else {}
                self._set(eid, "on" if service == "turn_on" else "off", **extra)
        elif domain == "cover":
            pos = a.get("current_position")
            if service == "toggle":
                service = "close_cover" if st["state"] == "open" else "open_cover"
            if service == "open_cover":
                self._set(eid, "open", **({"current_position": 100} if pos is not None else {}))
            elif service == "close_cover":
                self._set(eid, "closed", **({"current_position": 0} if pos is not None else {}))
            elif service == "set_cover_position":
                p = int(data.get("position", 0))
                self._set(eid, "open" if p > 0 else "closed", current_position=p)
        elif domain == "climate":
            if service == "set_temperature":
                self._set(eid, None, temperature=float(data["temperature"]))
            elif service == "set_hvac_mode":
                m = data.get("hvac_mode")
                self._set(eid, m, hvac_action="off" if m == "off" else "heating")
            elif service == "set_preset_mode":
                self._set(eid, None, preset_mode=data.get("preset_mode"))
        elif domain == "media_player":
            s = st["state"]
            if service == "media_play_pause":
                self._set(eid, "paused" if s == "playing" else "playing")
            elif service in ("media_play", "media_pause", "media_stop"):
                self._set(eid, {"media_play": "playing", "media_pause": "paused", "media_stop": "idle"}[service])
            elif service == "volume_set":
                self._set(eid, None, volume_level=float(data["volume_level"]))
            elif service == "volume_mute":
                self._set(eid, None, is_volume_muted=bool(data.get("is_volume_muted")))
            elif service == "select_source":
                self._set(eid, None, source=data.get("source"))
            elif service in ("turn_off", "turn_on"):
                self._set(eid, "off" if service == "turn_off" else "idle")
            elif service in ("media_next_track", "media_previous_track"):
                self._set(eid, None, media_title=random.choice(["Sommarpsalm", "Vintersaga", "Jag vill ha en egen måne",
                                                                "Främling", "Dansa i neon"]))
        elif domain == "lock":
            self._set(eid, "unlocked" if service in ("unlock", "open") else "locked")
        elif domain == "scene" or domain == "script":
            self._set(eid, _now_iso() if domain == "scene" else "off")
        elif domain == "vacuum":
            self._set(eid, {"start": "cleaning", "pause": "paused", "stop": "idle",
                            "return_to_base": "returning", "locate": None}[service])

    async def history(self, entity_id: str, hours: int) -> list[dict]:
        st = self.states.get(entity_id)
        if st is None:
            return []
        now = time.time()
        try:
            base = float(st["state"])
        except ValueError:
            # binärt: några av/på-växlingar
            out, s = [], "off"
            for i in range(0, hours * 60, 97):
                out.append({"t": now - hours * 3600 + i * 60, "s": s})
                s = "on" if s == "off" else "off"
            out.append({"t": now, "s": st["state"]})
            return out
        amp = max(abs(base) * 0.08, 0.6)
        pts = []
        for i in range(hours * 6 + 1):
            t = now - hours * 3600 + i * 600
            v = base + amp * math.sin(i / 9) + amp * 0.3 * math.sin(i / 2.3)
            pts.append({"t": t, "s": f"{v:.2f}"})
        pts.append({"t": now, "s": st["state"]})
        return pts

    async def forecast(self, entity_id: str, kind: str) -> list[dict]:
        from datetime import timedelta

        conds = ["cloudy", "partlycloudy", "sunny", "snowy", "rainy", "partlycloudy", "cloudy", "sunny"]
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        out = []
        for i in range(24 if kind == "hourly" else 7):
            t = now + (timedelta(hours=i + 1) if kind == "hourly" else timedelta(days=i))
            base = -3 + 4 * math.sin(i / 3)
            item = {"datetime": t.isoformat(), "condition": conds[i % len(conds)] if kind != "hourly" else conds[(i // 5) % 8],
                    "temperature": round(base + (2.5 if kind != "hourly" else math.sin(i / 4) * 2), 1),
                    "precipitation": round(max(0, math.sin(i * 1.7)) * 2.4, 1), "wind_speed": round(3 + math.cos(i) * 2, 1)}
            if kind != "hourly":
                item["templow"] = round(base - 4 - abs(math.cos(i)) * 2, 1)
            out.append(item)
        return out

    async def fetch_image(self, path: str) -> tuple[bytes, str]:
        svg = CAMERA_SVG.replace("{time}", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        return svg.encode(), "image/svg+xml"


def _hs_to_rgb(h: float, s: float) -> list[int]:
    import colorsys

    r, g, b = colorsys.hsv_to_rgb((float(h) % 360) / 360, float(s) / 100, 1)
    return [round(r * 255), round(g * 255), round(b * 255)]


def _kelvin_rgb(k: int) -> list[int]:
    t = max(1000, min(40000, k)) / 100
    r = 255 if t <= 66 else 329.7 * ((t - 60) ** -0.1332)
    g = 99.47 * math.log(t) - 161.12 if t <= 66 else 288.12 * ((t - 60) ** -0.0755)
    b = 255 if t >= 66 else (0 if t <= 19 else 138.52 * math.log(t - 10) - 305.04)
    return [max(0, min(255, round(x))) for x in (r, g, b)]
