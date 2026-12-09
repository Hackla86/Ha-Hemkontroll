"""Läser elpriser för idag och imorgon ur olika integrationer (samma format som Energistyrning).

Resultatet är en lista med perioder: {"s": start (unix-sekunder), "e": slut, "p": pris}.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone, tzinfo

# (nyckel för idag, nyckel för imorgon) – testas i ordning, första som finns används.
ATTRIBUTE_KEYS = [
    ("raw_today", "raw_tomorrow"),          # Nordpool (HACS), Energi Data Service
    ("prices_today", "prices_tomorrow"),    # Entso-e
    ("today", "tomorrow"),                  # Nordpool (HACS) – lista med tal
    ("prices", None),
    ("data", None),
    ("forecast", None),
]
START_KEYS = ("start", "time", "hour", "startsAt", "start_time", "from", "datetime")
END_KEYS = ("end", "end_time", "to", "endsAt")
VALUE_KEYS = ("value", "price", "total", "price_per_kwh", "price_ct_per_kwh")


def _parse_dt(value, tz: tzinfo) -> datetime | None:
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str) and value:
        try:
            dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz)
    return dt.astimezone(timezone.utc)


def _to_float(value) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if f == f else None


def _day_bounds(day: date, tz: tzinfo) -> tuple[datetime, datetime]:
    start = datetime(day.year, day.month, day.day, tzinfo=tz).astimezone(timezone.utc)
    nxt = day + timedelta(days=1)
    end = datetime(nxt.year, nxt.month, nxt.day, tzinfo=tz).astimezone(timezone.utc)
    return start, end


def _number_list(values: list, day: date, tz: tzinfo) -> list[tuple]:
    start, end = _day_bounds(day, tz)
    step = (end - start) / len(values)  # 24/96 värden och sommar-/vintertid (23/25 h)
    out = []
    for i, v in enumerate(values):
        p = _to_float(v)
        if p is not None:
            out.append((start + step * i, start + step * (i + 1), p))
    return out


def _dict_list(items: list, tz: tzinfo) -> list[tuple]:
    rows = []
    for item in items:
        if not isinstance(item, dict):
            continue
        start = next((_parse_dt(item[k], tz) for k in START_KEYS if k in item), None)
        end = next((_parse_dt(item[k], tz) for k in END_KEYS if k in item), None)
        price = next((_to_float(item[k]) for k in VALUE_KEYS if k in item), None)
        if start is not None and price is not None:
            rows.append([start, end, price])
    rows.sort(key=lambda r: r[0])
    for i, row in enumerate(rows):
        if row[1] is None:
            if i + 1 < len(rows):
                row[1] = rows[i + 1][0]
            elif i > 0:
                row[1] = row[0] + (rows[i - 1][1] - rows[i - 1][0])
            else:
                row[1] = row[0] + timedelta(hours=1)
    return [tuple(r) for r in rows if r[1] > r[0]]


def _any(value, day: date, tz: tzinfo) -> list[tuple]:
    if not isinstance(value, list) or not value:
        return []
    if any(isinstance(v, dict) for v in value):
        return _dict_list(value, tz)
    return _number_list(value, day, tz)


def _out(slots: list[tuple]) -> list[dict]:
    by_start = {}
    for s in slots:
        by_start[s[0]] = s
    out: list[dict] = []
    last_end = None
    for s, e, p in sorted(by_start.values(), key=lambda x: x[0]):
        if last_end and s < last_end:
            continue
        out.append({"s": s.timestamp(), "e": e.timestamp(), "p": p})
        last_end = e
    return out


def from_attributes(attrs: dict, now: datetime, tz: tzinfo) -> list[dict]:
    today = now.astimezone(tz).date()
    for key_today, key_tomorrow in ATTRIBUTE_KEYS:
        slots = _any(attrs.get(key_today), today, tz)
        if not slots:
            continue
        if key_tomorrow and attrs.get("tomorrow_valid", True) is not False:
            slots += _any(attrs.get(key_tomorrow), today + timedelta(days=1), tz)
        return _out(slots)
    return []


def from_nordpool_official(responses: list[dict], divisor: float = 1000.0) -> list[dict]:
    """Svar från nordpool.get_prices_for_date: {"SE3": [{"start","end","price"}]} i valuta/MWh."""
    slots: list[tuple] = []
    for resp in responses:
        data = resp.get("service_response", resp) if isinstance(resp, dict) else None
        if not isinstance(data, dict):
            continue
        for items in data.values():
            if isinstance(items, list):
                slots += [(s, e, p / divisor) for s, e, p in _dict_list(items, timezone.utc)]
                break
    return _out(slots)
