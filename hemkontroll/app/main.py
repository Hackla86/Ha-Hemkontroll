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
from .prefs import PrefsStore, widget_refs

VERSION = "0.3.0"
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
    wanted = set(model["entities"]) | set(model["weather"]) | widget_refs(prefs)
    return {
        "type": "snapshot",
        "connected": link.connected,
        "version": VERSION,
        "location": link.config.get("location_name"),
        **model,
        "states": {eid: _slim(link.states[eid]) for eid in wanted if eid in link.states},
        "prefs": prefs,
    }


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
