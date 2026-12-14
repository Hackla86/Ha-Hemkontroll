"""Webbserver (Ingress) för Hemkontroll."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re

from aiohttp import WSMsgType, web

from .ha_link import BaseLink, HAError, HALink
from .model import build_model, service_allowed
from . import prices
from .prefs import PrefsStore, alert_refs, widget_refs

VERSION = "0.4.3"
WEB_DIR = os.path.join(os.path.dirname(__file__), "web")
INGRESS_IPS = {"172.30.32.2", "127.0.0.1", "::1"}
IMAGE_PATH_RE = re.compile(r"^/api/(media_player_proxy|image_proxy|camera_proxy)/[a-z_]+\.[a-z0-9_]+(\?[\w=&%.\-]*)?$")

_LOG = logging.getLogger("hemkontroll")


@web.middleware
async def only_ingress(request: web.Request, handler):
    if request.app["restrict"] and request.remote not in INGRESS_IPS:
        raise web.HTTPForbidden(text="Endast åtkomst via Home Assistant")
    resp = await handler(request)
    if request.path.startswith("/api/") and not request.path.startswith("/api/image") and not resp.prepared:
        resp.headers["Cache-Control"] = "no-store"
    return resp


def _link(request) -> BaseLink:
    return request.app["link"]


def snapshot(app: web.Application) -> dict:
    link: BaseLink = app["link"]
    prefs = app["prefs"].values
    model = build_model(link.areas, link.floors, link.devices, link.entity_reg, link.states, prefs)
    extra = widget_refs(prefs) | alert_refs(prefs)
    if any(a.get("type") == "batteries" and a.get("enabled") for a in prefs.get("alerts") or []):
        extra |= battery_ids(link.states)
    wanted = set(model["entities"]) | set(model["weather"]) | extra
    return {
        "type": "snapshot",
        "connected": link.connected,
        "version": VERSION,
        "location": link.config.get("location_name"),
        **model,
        "states": {eid: _slim(link.states[eid]) for eid in wanted if eid in link.states},
        "prefs": prefs,
        "extra": sorted(e for e in extra if e in link.states),
    }


def battery_ids(states: dict) -> set[str]:
    """Batterinivåer (ofta diagnostikentiteter som annars inte skickas) för påminnelsen om låga batterier."""
    out = set()
    for eid, st in states.items():
        a = st.get("attributes") or {}
        if a.get("device_class") != "battery":
            continue
        if (eid.startswith("sensor.") and a.get("unit_of_measurement") == "%") or eid.startswith("binary_sensor."):
            out.add(eid)
    return out


def _slim(state: dict | None) -> dict | None:
    if state is None:
        return None
    return {"s": state.get("state"), "a": state.get("attributes") or {}, "lc": state.get("last_changed")}


async def _body(request) -> dict:
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        raise web.HTTPBadRequest(text="Ogiltig JSON")
    if not isinstance(body, dict):
        raise web.HTTPBadRequest(text="Ogiltig JSON")
    return body


async def index(request):
    with open(os.path.join(WEB_DIR, "index.html"), encoding="utf-8") as fh:
        html = fh.read().replace("{{VERSION}}", VERSION)
    return web.Response(text=html, content_type="text/html", headers={"Cache-Control": "no-cache"})


async def get_snapshot(request):
    return web.json_response(snapshot(request.app))


async def post_call(request):
    body = await _body(request)
    domain, service = body.get("domain"), body.get("service")
    data = body.get("data") or {}
    if not isinstance(domain, str) or not isinstance(service, str) or not isinstance(data, dict):
        raise web.HTTPBadRequest(text="domain, service och data krävs")
    err = service_allowed(domain, service, data)
    if err:
        return web.json_response({"error": err}, status=403)
    try:
        await _link(request).call_service(domain, service, data)
    except HAError as e:
        return web.json_response({"error": str(e)}, status=502)
    return web.json_response({"ok": True})


async def post_prefs(request):
    body = await _body(request)
    errors = request.app["prefs"].update(body)
    if errors:
        return web.json_response({"errors": errors}, status=400)
    _broadcast(request.app, snapshot(request.app))
    return web.json_response({"ok": True, "prefs": request.app["prefs"].values})


async def get_history(request):
    eid = request.match_info["entity_id"]
    try:
        hours = max(1, min(168, int(request.query.get("hours", "24"))))
    except ValueError:
        hours = 24
    if eid not in _link(request).states:
        raise web.HTTPNotFound(text="Okänd entitet")
    try:
        points = await _link(request).history(eid, hours)
    except HAError as e:
        return web.json_response({"error": str(e)}, status=502)
    return web.json_response({"points": points})


async def get_camera(request):
    eid = request.match_info["entity_id"]
    if not eid.startswith("camera.") or eid not in _link(request).states:
        raise web.HTTPNotFound()
    try:
        data, ctype = await _link(request).fetch_image(f"/api/camera_proxy/{eid}")
    except HAError as e:
        raise web.HTTPBadGateway(text=str(e))
    return web.Response(body=data, content_type=ctype, headers={"Cache-Control": "no-store"})


FORECAST_TTL = 900


async def get_forecast(request):
    eid = request.match_info["entity_id"]
    kind = request.query.get("type", "daily")
    if not eid.startswith("weather.") or eid not in _link(request).states or kind not in ("daily", "hourly", "twice_daily"):
        raise web.HTTPNotFound(text="Okänd väderentitet")
    cache = request.app["forecasts"]
    hit = cache.get((eid, kind))
    now = asyncio.get_running_loop().time()
    if hit and now - hit[0] < FORECAST_TTL:
        return web.json_response({"forecast": hit[1]})
    try:
        fc = await _link(request).forecast(eid, kind)
    except HAError as e:
        return web.json_response({"error": f"Kunde inte hämta prognosen: {e}"}, status=502)
    cache[(eid, kind)] = (now, fc)
    return web.json_response({"forecast": fc})


PRICE_TTL = 600


async def get_prices(request):
    """Elpriser för idag och imorgon från en prissensor."""
    from datetime import date, datetime, timedelta, timezone
    from zoneinfo import ZoneInfo

    link = _link(request)
    eid = request.match_info["entity_id"]
    st = link.states.get(eid)
    if not eid.startswith("sensor.") or st is None:
        raise web.HTTPNotFound(text="Okänd prissensor")
    try:
        tz = ZoneInfo(link.config.get("time_zone") or "Europe/Stockholm")
    except Exception:  # noqa: BLE001
        tz = timezone.utc
    now = datetime.now(timezone.utc)
    unit = (st.get("attributes") or {}).get("unit_of_measurement") or ""
    slots = prices.from_attributes(st.get("attributes") or {}, now, tz)
    if not slots:
        reg = next((r for r in link.entity_reg if r.get("entity_id") == eid), {})
        if reg.get("platform") == "nordpool" and reg.get("config_entry_id"):
            cache = request.app["prices"]
            today = now.astimezone(tz).date()
            hit = cache.get(eid)
            loop_now = asyncio.get_running_loop().time()
            if hit and hit[0] == today and loop_now - hit[1] < PRICE_TTL:
                slots = hit[2]
            else:
                responses = []
                for offset in (0, 1):
                    day: date = today + timedelta(days=offset)
                    try:
                        responses.append(await link.service_response("nordpool", "get_prices_for_date",
                                                                     {"config_entry": reg["config_entry_id"], "date": day.isoformat()}))
                    except HAError as e:
                        if offset == 0:
                            return web.json_response({"error": f"Kunde inte hämta priser: {e}"}, status=502)
                slots = prices.from_nordpool_official(responses)
                cache[eid] = (today, loop_now, slots)
            unit = unit or "kr/kWh"
    if not slots:
        return web.json_response({"error": "Sensorn har ingen prislista för idag och imorgon."}, status=404)
    return web.json_response({"prices": slots, "unit": unit})


async def get_camera_stream(request):
    """Skickar vidare kamerans MJPEG-ström från Home Assistant."""
    eid = request.match_info["entity_id"]
    if not eid.startswith("camera.") or eid not in _link(request).states:
        raise web.HTTPNotFound()
    try:
        upstream = await _link(request).open_stream(f"/api/camera_proxy_stream/{eid}")
    except HAError as e:
        raise web.HTTPBadGateway(text=str(e))
    try:
        resp = web.StreamResponse(headers={"Content-Type": upstream.headers.get("Content-Type", "multipart/x-mixed-replace"),
                                           "Cache-Control": "no-store"})
        await resp.prepare(request)
        async for chunk in upstream.content.iter_any():
            await resp.write(chunk)
        return resp
    except (ConnectionResetError, ConnectionError):
        return resp
    finally:
        upstream.release()


async def get_image(request):
    path = request.query.get("path", "")
    if not IMAGE_PATH_RE.match(path):
        raise web.HTTPBadRequest(text="Otillåten bildsökväg")
    try:
        data, ctype = await _link(request).fetch_image(path)
    except HAError as e:
        raise web.HTTPBadGateway(text=str(e))
    return web.Response(body=data, content_type=ctype, headers={"Cache-Control": "max-age=300"})


# ---------------- WebSocket till webbläsaren ----------------
def _broadcast(app: web.Application, msg: dict) -> None:
    text = json.dumps(msg, ensure_ascii=False)
    for ws in list(app["clients"]):
        if ws.closed:
            app["clients"].discard(ws)
            continue
        asyncio.ensure_future(_safe_send(ws, text))


async def _safe_send(ws, text: str) -> None:
    try:
        await ws.send_str(text)
    except (ConnectionError, RuntimeError):
        pass


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=30)
    await ws.prepare(request)
    request.app["clients"].add(ws)
    await ws.send_str(json.dumps(snapshot(request.app), ensure_ascii=False))
    try:
        async for msg in ws:
            if msg.type == WSMsgType.ERROR:
                break
    finally:
        request.app["clients"].discard(ws)
    return ws


def _on_link_event(app: web.Application):
    def handler(kind: str, payload) -> None:
        if not app["clients"]:
            return
        if kind == "state":
            eid, new = payload
            _broadcast(app, {"type": "state", "id": eid, "state": _slim(new)})
        elif kind in ("snapshot", "connection"):
            _broadcast(app, snapshot(app))
    return handler


async def _startup(app):
    app["link"].add_listener(_on_link_event(app))
    await app["link"].start()


async def _cleanup(app):
    for ws in list(app["clients"]):
        await ws.close()
    await app["link"].stop()


def create_app(link: BaseLink | None = None, data_dir: str | None = None, restrict: bool | None = None) -> web.Application:
    if link is None:
        if os.environ.get("DEMO") == "1":
            from .demo import DemoLink
            link = DemoLink()
        else:
            link = HALink()
    app = web.Application(middlewares=[only_ingress])
    app["link"] = link
    app["prefs"] = PrefsStore(data_dir or os.environ.get("DATA_DIR", "/data"))
    app["clients"] = set()
    app["forecasts"] = {}
    app["prices"] = {}
    app["restrict"] = bool(os.environ.get("SUPERVISOR_TOKEN")) if restrict is None else restrict
    app.router.add_get("/", index)
    app.router.add_get("/api/snapshot", get_snapshot)
    app.router.add_get("/api/ws", ws_handler)
    app.router.add_post("/api/call", post_call)
    app.router.add_post("/api/prefs", post_prefs)
    app.router.add_get("/api/history/{entity_id}", get_history)
    app.router.add_get("/api/camera/{entity_id}", get_camera)
    app.router.add_get("/api/image", get_image)
    app.router.add_get("/api/forecast/{entity_id}", get_forecast)
    app.router.add_get("/api/camera_stream/{entity_id}", get_camera_stream)
    app.router.add_get("/api/prices/{entity_id}", get_prices)
    app.router.add_static("/static/", WEB_DIR)
    app.on_startup.append(_startup)
    app.on_cleanup.append(_cleanup)
    return app


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    _LOG.info("Hemkontroll %s startar", VERSION)
    web.run_app(create_app(), host="0.0.0.0", port=int(os.environ.get("PORT", "8099")), print=None)


if __name__ == "__main__":
    main()
