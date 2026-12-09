import asyncio

import pytest
from aiohttp.test_utils import TestClient, TestServer

from app.demo import DemoLink
from app.main import create_app
from app.model import build_model, service_allowed


def test_model_groups_and_filters():
    link = DemoLink()
    m = build_model(link.areas, link.floors, link.devices, link.entity_reg, link.states)
    ents = m["entities"]
    assert ents["light.kok_tak"]["area"] == "kok"
    assert ents["light.kok_tak"]["category"] == "light"
    assert ents["cover.garageport"]["category"] == "cover"
    assert "sensor.kok_lampa_signal" not in ents          # diagnostik filtreras bort
    assert "weather.hemma" not in ents and m["weather"] == ["weather.hemma"]
    assert ents["script.godnatt"]["area"] is None
    assert [f["id"] for f in m["floors"]] == ["bv", "ov", "ute"]
    assert {a["id"] for a in m["areas"]} == {a["area_id"] for a in link.areas}
    assert m["categories"][0]["id"] == "light"


def test_area_from_device_and_hidden_registry():
    areas = [{"area_id": "kok", "name": "Kök"}]
    devices = [{"id": "d1", "area_id": "kok", "name": "Lampa"}]
    reg = [{"entity_id": "light.a", "device_id": "d1"},
           {"entity_id": "light.b", "hidden_by": "user"},
           {"entity_id": "switch.c", "disabled_by": "integration"}]
    states = {e: {"entity_id": e, "state": "on", "attributes": {}} for e in ("light.a", "light.b", "switch.c", "automation.x")}
    m = build_model(areas, [], devices, reg, states, {"names": {"light.a": "Mitt namn"}})
    assert list(m["entities"]) == ["light.a"]
    assert m["entities"]["light.a"]["area"] == "kok"
    assert m["entities"]["light.a"]["name"] == "Mitt namn"


def test_service_allowlist():
    assert service_allowed("light", "turn_on", {"entity_id": "light.a"}) is None
    assert service_allowed("light", "turn_on", {"entity_id": ["light.a", "light.b"]}) is None
    assert service_allowed("light", "turn_on", {"entity_id": "switch.a"})
    assert service_allowed("homeassistant", "restart", {"entity_id": "x.y"})
    assert service_allowed("lock", "unlock", {})
    assert service_allowed("shell_command", "run", {"entity_id": "shell_command.x"})


@pytest.fixture
async def client(tmp_path):
    link = DemoLink(tick=3600)
    app = create_app(link=link, data_dir=str(tmp_path), restrict=False)
    async with TestClient(TestServer(app)) as c:
        c.link = link
        yield c


async def test_index_and_snapshot(client):
    r = await client.get("/")
    assert r.status == 200 and "Hemkontroll" in await r.text()
    r = await client.get("/api/snapshot")
    snap = await r.json()
    assert snap["connected"] and snap["states"]["light.kok_tak"]["s"] == "on"
    assert "sensor.kok_lampa_signal" not in snap["states"]
    r = await client.get("/static/app.js")
    assert r.status == 200


async def test_call_and_ws_push(client):
    ws = await client.ws_connect("/api/ws")
    first = await ws.receive_json()
    assert first["type"] == "snapshot"
    r = await client.post("/api/call", json={"domain": "light", "service": "toggle", "data": {"entity_id": "light.kok_tak"}})
    assert r.status == 200
    msg = await asyncio.wait_for(ws.receive_json(), 2)
    assert msg == {"type": "state", "id": "light.kok_tak", "state": msg["state"]} and msg["state"]["s"] == "off"
    r = await client.post("/api/call", json={"domain": "homeassistant", "service": "restart", "data": {"entity_id": "x.y"}})
    assert r.status == 403
    await ws.close()


async def test_light_brightness_and_cover(client):
    await client.post("/api/call", json={"domain": "light", "service": "turn_on",
                                         "data": {"entity_id": "light.kok_fonster", "brightness_pct": 40}})
    assert client.link.states["light.kok_fonster"]["attributes"]["brightness"] == 102
    await client.post("/api/call", json={"domain": "cover", "service": "set_cover_position",
                                         "data": {"entity_id": "cover.vardagsrum_persienn", "position": 30}})
    assert client.link.states["cover.vardagsrum_persienn"]["attributes"]["current_position"] == 30


async def test_prefs_roundtrip(client, tmp_path):
    r = await client.post("/api/prefs", json={"favorites": ["light.kok_tak", "light.kok_tak", 5], "accent": "blue"})
    body = await r.json()
    assert body["prefs"]["favorites"] == ["light.kok_tak"] and body["prefs"]["accent"] == "blue"
    r = await client.post("/api/prefs", json={"accent": "neon"})
    assert r.status == 400
    assert (tmp_path / "prefs.json").exists()


async def test_history_and_images(client):
    r = await client.get("/api/history/sensor.kok_temperatur?hours=24")
    pts = (await r.json())["points"]
    assert len(pts) > 100
    r = await client.get("/api/camera/camera.entre")
    assert r.status == 200
    r = await client.get("/api/image", params={"path": "/api/config"})
    assert r.status == 400
    r = await client.get("/api/image", params={"path": "/api/media_player_proxy/media_player.vardagsrum?token=abc&cache=1"})
    assert r.status == 200


async def test_custom_pages(client):
    page = {"id": "p1", "title": "  Kväll ", "icon": "moon", "sections": [
        {"id": "s1", "title": "Lampor", "kind": "entities",
         "items": [{"id": "light.kok_tak", "size": "big"}, "light.kok_bank", {"id": "light.kok_tak"}, {"id": "x.y", "size": "jättestor"}]},
        {"id": "s2", "title": "", "kind": "rooms", "items": [{"id": "kok"}]}]}
    r = await client.post("/api/prefs", json={"pages": [page], "start_page": "p1", "show_rooms": False})
    prefs = (await r.json())["prefs"]
    p = prefs["pages"][0]
    assert p["title"] == "Kväll" and prefs["start_page"] == "p1" and prefs["show_rooms"] is False
    assert p["sections"][0]["items"] == [{"id": "light.kok_tak", "size": "big"}, {"id": "light.kok_bank", "size": "normal"},
                                        {"id": "x.y", "size": "normal"}]
    assert p["sections"][1]["kind"] == "rooms"
    for bad in ({"pages": [{"id": "../x"}]}, {"pages": [page, page]}, {"start_page": "a b"}, {"show_rooms": "ja"}):
        r = await client.post("/api/prefs", json=bad)
        assert r.status == 400, bad


async def test_widgets_and_modules(client):
    widgets = {
        "tank1": {"type": "tank", "title": " Ackumulator ", "top": "sensor.ackumulator_topp", "bottom": "sensor.ackumulator_botten",
                  "min": 25, "max": 85.5, "volume": None, "bad key": 1, "nested": {"x": 1}, "nan": float("inf")},
        "grp": {"type": "group", "title": "Kväll", "entities": ["light.kok_tak", 5, "", "light.kok_bank"], "icon": "moon"},
    }
    page = {"id": "p1", "title": "Pannrum", "sections": [{"id": "s1", "items": [{"id": "w:tank1", "size": "tall"},
                                                                               {"id": "w:grp", "size": "full"}]}]}
    r = await client.post("/api/prefs", json={"widgets": widgets, "pages": [page], "modules": {"boiler": False}})
    assert r.status == 200
    prefs = (await r.json())["prefs"]
    tank = prefs["widgets"]["tank1"]
    assert tank["title"] == "Ackumulator" and tank["max"] == 85.5 and tank["volume"] is None
    assert "bad key" not in tank and "nested" not in tank and "nan" not in tank
    assert prefs["widgets"]["grp"]["entities"] == ["light.kok_tak", "light.kok_bank"]
    assert [i["size"] for i in prefs["pages"][0]["sections"][0]["items"]] == ["tall", "full"]
    assert prefs["modules"] == {"boiler": False}
    snap = await (await client.get("/api/snapshot")).json()
    assert "sensor.ackumulator_topp" in snap["states"]
    for bad in ({"widgets": {"x": {"type": "virus"}}}, {"widgets": {"../x": {"type": "tank"}}},
                {"modules": {"rymdskepp": True}}, {"modules": {"tank": "ja"}}):
        r = await client.post("/api/prefs", json=bad)
        assert r.status == 400, bad


async def test_forecast_and_camera_stream(client):
    r = await client.get("/api/forecast/weather.hemma?type=hourly")
    fc = (await r.json())["forecast"]
    assert len(fc) == 24 and "templow" not in fc[0]
    r = await client.get("/api/forecast/weather.hemma")
    fc = (await r.json())["forecast"]
    assert len(fc) == 7 and "templow" in fc[0]
    assert (await client.get("/api/forecast/light.kok_tak")).status == 404
    assert (await client.get("/api/forecast/weather.hemma?type=minutely")).status == 404
    # demoläget har ingen ström: webbläsaren faller då tillbaka på stillbilder
    assert (await client.get("/api/camera_stream/camera.entre")).status == 502
    assert (await client.get("/api/camera_stream/light.kok_tak")).status == 404
