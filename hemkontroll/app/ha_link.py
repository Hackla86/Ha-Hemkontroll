"""Beständig WebSocket-anslutning till Home Assistant.

Inuti ett tillägg används Supervisor-proxyn (SUPERVISOR_TOKEN).
För utveckling utanför HA kan HA_URL + HA_TOKEN (long-lived token) sättas.

Länken håller en aktuell kopia av tillstånd och register (rum, våningar,
enheter, entiteter) och meddelar lyssnare när något ändras.
"""
from __future__ import annotations

import asyncio
import itertools
import logging
import os
from typing import Any, Callable

import aiohttp

_LOG = logging.getLogger(__name__)

REGISTRY_EVENTS = (
    "area_registry_updated",
    "device_registry_updated",
    "entity_registry_updated",
    "floor_registry_updated",
)


class HAError(Exception):
    pass


Listener = Callable[[str, Any], None]


class BaseLink:
    """Gemensamt gränssnitt för riktig HA och demoläget."""

    def __init__(self):
        self.connected = False
        self.areas: list[dict] = []
        self.floors: list[dict] = []
        self.devices: list[dict] = []
        self.entity_reg: list[dict] = []
        self.states: dict[str, dict] = {}
        self.config: dict = {}
        self._listeners: set[Listener] = set()

    def add_listener(self, fn: Listener) -> None:
        self._listeners.add(fn)

    def remove_listener(self, fn: Listener) -> None:
        self._listeners.discard(fn)

    def _emit(self, kind: str, payload: Any = None) -> None:
        for fn in list(self._listeners):
            try:
                fn(kind, payload)
            except Exception:  # noqa: BLE001
                _LOG.exception("Lyssnare kraschade")

    async def start(self) -> None:  # pragma: no cover - överskuggas
        raise NotImplementedError

    async def stop(self) -> None:  # pragma: no cover
        pass

    async def call_service(self, domain: str, service: str, data: dict) -> None:  # pragma: no cover
        raise NotImplementedError

    async def history(self, entity_id: str, hours: int) -> list[dict]:  # pragma: no cover
        return []

    async def fetch_image(self, path: str) -> tuple[bytes, str]:  # pragma: no cover
        raise HAError("Bilder stöds inte")

    async def forecast(self, entity_id: str, kind: str) -> list[dict]:  # pragma: no cover
        raise HAError("Prognos stöds inte")

    async def service_response(self, domain: str, service: str, data: dict) -> dict:  # pragma: no cover
        raise HAError("Stöds inte")

    async def open_stream(self, path: str):  # pragma: no cover
        """Öppnar en strömmande HTTP-förfrågan (t.ex. MJPEG). Anroparen måste anropa release()."""
        raise HAError("Direktbild stöds inte")


class HALink(BaseLink):
    def __init__(self):
        super().__init__()
        token = os.environ.get("SUPERVISOR_TOKEN")
        if token:
            self.http_base = "http://supervisor/core"
            self.ws_url = "ws://supervisor/core/websocket"
        else:
            url = os.environ.get("HA_URL", "http://homeassistant.local:8123").rstrip("/")
            token = os.environ.get("HA_TOKEN", "")
            self.http_base = url
            self.ws_url = url.replace("http", "ws", 1) + "/api/websocket"
        self.token = token
        self._session: aiohttp.ClientSession | None = None
        self._ws: aiohttp.ClientWebSocketResponse | None = None
        self._ids = itertools.count(1)
        self._pending: dict[int, asyncio.Future] = {}
        self._task: asyncio.Task | None = None
        self._reg_refresh: asyncio.Task | None = None

    # ---------- livscykel ----------
    async def start(self) -> None:
        self._session = aiohttp.ClientSession(headers={"Authorization": f"Bearer {self.token}"})
        self._task = asyncio.create_task(self._run_forever())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        if self._ws and not self._ws.closed:
            await self._ws.close()
        if self._session:
            await self._session.close()

    async def _run_forever(self) -> None:
        delay = 2
        while True:
            try:
                await self._connect_once()
                delay = 2
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOG.warning("Tappade anslutningen till Home Assistant: %s", err)
            if self.connected:
                self.connected = False
                self._emit("connection", False)
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(HAError("Anslutningen bröts"))
            self._pending.clear()
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)

    async def _connect_once(self) -> None:
        assert self._session is not None
        async with self._session.ws_connect(self.ws_url, heartbeat=30, max_msg_size=0) as ws:
            self._ws = ws
            msg = await ws.receive_json(timeout=15)
            if msg.get("type") == "auth_required":
                await ws.send_json({"type": "auth", "access_token": self.token})
                msg = await ws.receive_json(timeout=15)
            if msg.get("type") != "auth_ok":
                raise HAError("Autentisering mot Home Assistant misslyckades")
            reader = asyncio.create_task(self._reader(ws))
            try:
                await self._command({"type": "subscribe_events", "event_type": "state_changed"})
                for ev in REGISTRY_EVENTS:
                    try:
                        await self._command({"type": "subscribe_events", "event_type": ev})
                    except HAError:
                        pass  # äldre HA saknar t.ex. våningar
                self.config = await self._command({"type": "get_config"}) or {}
                await self._load_registries()
                states = await self._command({"type": "get_states"}) or []
                self.states = {s["entity_id"]: s for s in states}
                self.connected = True
                _LOG.info("Ansluten till Home Assistant (%d entiteter)", len(self.states))
                self._emit("snapshot")
                await reader
            finally:
                reader.cancel()

    async def _load_registries(self) -> None:
        self.areas = await self._command({"type": "config/area_registry/list"}) or []
        try:
            self.floors = await self._command({"type": "config/floor_registry/list"}) or []
        except HAError:
            self.floors = []
        self.devices = await self._command({"type": "config/device_registry/list"}) or []
        self.entity_reg = await self._command({"type": "config/entity_registry/list"}) or []

    async def _refresh_registries(self) -> None:
        await asyncio.sleep(1.5)  # samla ihop flera snabba ändringar
        try:
            await self._load_registries()
            self._emit("snapshot")
        except HAError as err:
            _LOG.warning("Kunde inte läsa om registren: %s", err)

    async def _reader(self, ws) -> None:
        async for raw in ws:
            if raw.type != aiohttp.WSMsgType.TEXT:
                if raw.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                    break
                continue
            data = raw.json()
            for msg in data if isinstance(data, list) else [data]:
                self._handle(msg)

    def _handle(self, msg: dict) -> None:
        mtype = msg.get("type")
        if mtype == "result":
            fut = self._pending.pop(msg.get("id"), None)
            if fut and not fut.done():
                if msg.get("success"):
                    fut.set_result(msg.get("result"))
                else:
                    err = msg.get("error") or {}
                    fut.set_exception(HAError(err.get("message") or str(err)))
        elif mtype == "event":
            event = msg.get("event") or {}
            etype = event.get("event_type")
            if etype == "state_changed":
                d = event.get("data") or {}
                eid = d.get("entity_id")
                new = d.get("new_state")
                if new is None:
                    self.states.pop(eid, None)
                else:
                    self.states[eid] = new
                self._emit("state", (eid, new))
            elif etype in REGISTRY_EVENTS:
                if self._reg_refresh is None or self._reg_refresh.done():
                    self._reg_refresh = asyncio.create_task(self._refresh_registries())

    async def _command(self, payload: dict, timeout: float = 20) -> Any:
        ws = self._ws
        if ws is None or ws.closed:
            raise HAError("Inte ansluten till Home Assistant")
        mid = next(self._ids)
        fut = asyncio.get_running_loop().create_future()
        self._pending[mid] = fut
        await ws.send_json({"id": mid, **payload})
        try:
            return await asyncio.wait_for(fut, timeout)
        except asyncio.TimeoutError as err:
            self._pending.pop(mid, None)
            raise HAError("Home Assistant svarade inte i tid") from err

    # ---------- publika anrop ----------
    async def call_service(self, domain: str, service: str, data: dict) -> None:
        await self._command({"type": "call_service", "domain": domain, "service": service, "service_data": data})

    async def history(self, entity_id: str, hours: int) -> list[dict]:
        from datetime import datetime, timedelta, timezone

        start = datetime.now(timezone.utc) - timedelta(hours=hours)
        res = await self._command({
            "type": "history/history_during_period",
            "start_time": start.isoformat(),
            "entity_ids": [entity_id],
            "minimal_response": True,
            "no_attributes": True,
            "significant_changes_only": False,
        }, timeout=30) or {}
        out = []
        for row in res.get(entity_id, []):
            ts = row.get("lu") or row.get("lc")
            if ts is not None:
                out.append({"t": float(ts), "s": row.get("s")})
        return out

    async def fetch_image(self, path: str) -> tuple[bytes, str]:
        assert self._session is not None
        try:
            async with self._session.get(self.http_base + path, timeout=aiohttp.ClientTimeout(total=20)) as resp:
                if resp.status >= 400:
                    raise HAError(f"HTTP {resp.status}")
                return await resp.read(), resp.content_type or "image/jpeg"
        except (aiohttp.ClientError, asyncio.TimeoutError) as err:
            raise HAError(str(err)) from err

    async def forecast(self, entity_id: str, kind: str) -> list[dict]:
        res = await self._command({
            "type": "call_service", "domain": "weather", "service": "get_forecasts",
            "service_data": {"type": kind}, "target": {"entity_id": entity_id}, "return_response": True,
        }, timeout=30) or {}
        data = (res.get("response") or {}).get(entity_id) or {}
        return data.get("forecast") or []

    async def service_response(self, domain: str, service: str, data: dict) -> dict:
        res = await self._command({"type": "call_service", "domain": domain, "service": service,
                                   "service_data": data, "return_response": True}, timeout=30) or {}
        return res.get("response") or {}

    async def open_stream(self, path: str):
        assert self._session is not None
        try:
            resp = await self._session.get(self.http_base + path,
                                           timeout=aiohttp.ClientTimeout(total=None, sock_connect=10, sock_read=30))
        except (aiohttp.ClientError, asyncio.TimeoutError) as err:
            raise HAError(str(err)) from err
        if resp.status >= 400:
            resp.release()
            raise HAError(f"HTTP {resp.status}")
        return resp
