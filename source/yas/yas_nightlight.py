#!/usr/bin/env python3
"""Generate Yas Marina's night lightmap from its existing lamps and centreline.

The lamp positions and track surface are source data; this script adds no poles,
lights, or track geometry. It borrows Marina's soft, overlapping light-pool
method, but projects Yas's own lamps onto Yas's own centreline.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
TRACK = ROOT / "game" / "public" / "track_yas"
RES = 2.0
MARGIN = 140.0
LONG_RADIUS = 28.0
CROSS_RADIUS = 20.0
POLE_RADIUS = 11.0


def main() -> None:
    surface = json.loads((TRACK / "surface.json").read_text())
    lamp_data = json.loads((TRACK / "lamps.json").read_text())
    cx = np.asarray(surface["cx"], dtype=np.float32)
    cz = np.asarray(surface["cz"], dtype=np.float32)
    lamps = np.asarray(lamp_data["p"], dtype=np.float32).reshape(-1, 3)
    if int(surface["N"]) != len(cx) or len(cx) != len(cz) or int(lamp_data["n"]) != len(lamps):
        raise ValueError("Yas surface/lamps metadata does not match its arrays")
    if len(lamps) != 142:
        raise ValueError(f"Expected the existing 142 Yas lamps, found {len(lamps)}")

    x0 = float(math.floor((float(cx.min()) - MARGIN) / 10.0) * 10.0)
    z0 = float(math.floor((float(cz.min()) - MARGIN) / 10.0) * 10.0)
    x1 = float(math.ceil((float(cx.max()) + MARGIN) / 10.0) * 10.0)
    z1 = float(math.ceil((float(cz.max()) + MARGIN) / 10.0) * 10.0)
    width = int(round((x1 - x0) / RES))
    height = int(round((z1 - z0) / RES))
    acc = np.zeros((height, width), dtype=np.float32)

    def splat(px: float, pz: float, tx: float, tz: float, r_long: float, r_cross: float, weight: float) -> None:
        # Ellipse aligned with the local track tangent, with a bounded soft falloff.
        nx, nz = -tz, tx
        extent_x = 3.2 * math.sqrt((r_long * tx) ** 2 + (r_cross * nx) ** 2)
        extent_z = 3.2 * math.sqrt((r_long * tz) ** 2 + (r_cross * nz) ** 2)
        ix, iz = int(round((px - x0) / RES)), int(round((pz - z0) / RES))
        rx, rz = int(math.ceil(extent_x / RES)), int(math.ceil(extent_z / RES))
        xa, xb = max(0, ix - rx), min(width, ix + rx + 1)
        za, zb = max(0, iz - rz), min(height, iz + rz + 1)
        if xa >= xb or za >= zb:
            return
        gx = (np.arange(xa, xb, dtype=np.float32) - ix) * RES
        gz = (np.arange(za, zb, dtype=np.float32) - iz) * RES
        along = gx[None, :] * tx + gz[:, None] * tz
        across = -gx[None, :] * tz + gz[:, None] * tx
        r2 = (along / r_long) ** 2 + (across / r_cross) ** 2
        acc[za:zb, xa:xb] += weight * (1.0 + r2) ** -1.5

    distances = []
    for lx, _ly, lz in lamps:
        d2 = (cx - lx) ** 2 + (cz - lz) ** 2
        i = int(np.argmin(d2))
        distance = float(math.sqrt(float(d2[i])))
        distances.append(distance)
        prev_i, next_i = (i - 1) % len(cx), (i + 1) % len(cx)
        tx, tz = float(cx[next_i] - cx[prev_i]), float(cz[next_i] - cz[prev_i])
        norm = math.hypot(tx, tz)
        if norm < 1e-6:
            raise ValueError(f"Degenerate Yas centreline tangent at station {i}")
        tx, tz = tx / norm, tz / norm
        # The main pool lands on the real racing surface; lamp-to-track distance
        # only attenuates influence, so even the outermost existing lamps remain data.
        weight = 1.0 / (1.0 + (distance / 55.0) ** 2)
        splat(float(cx[i]), float(cz[i]), tx, tz, LONG_RADIUS, CROSS_RADIUS, weight)
        # A smaller pool around the actual source lights the adjacent verge/paddock.
        splat(float(lx), float(lz), tx, tz, POLE_RADIUS, POLE_RADIUS, 0.22)

    ci = np.clip(((cx - x0) / RES).astype(int), 0, width - 1)
    cj = np.clip(((cz - z0) / RES).astype(int), 0, height - 1)
    centre = acc[cj, ci]
    p85 = float(np.percentile(centre, 85))
    if not math.isfinite(p85) or p85 <= 1e-6:
        raise ValueError("Yas lamp projections produced no centreline illumination")
    lm = np.clip(acc / p85 * 0.8, 0.0, 1.0)
    image = Image.fromarray(np.rint(lm * 255.0).astype(np.uint8), mode="L")
    image.save(TRACK / "lightmap.png", optimize=True)
    (TRACK / "lightmap.json").write_text(json.dumps({"x0": x0, "z0": z0, "w": width, "h": height, "res": RES}, separators=(",", ":")) + "\n")

    print(json.dumps({
        "lamps": len(lamps),
        "projected_lamps": len(distances),
        "nearest_centerline_m": {"p50": round(float(np.percentile(distances, 50)), 2), "p90": round(float(np.percentile(distances, 90)), 2), "max": round(max(distances), 2)},
        "lightmap": {"width": width, "height": height, "meters_per_pixel": RES, "bytes": (TRACK / "lightmap.png").stat().st_size},
        "centerline_light": {"min": round(float(centre.min()), 3), "median": round(float(np.median(centre)), 3), "p85": round(p85, 3), "max": round(float(centre.max()), 3)},
        "normalized_centerline": {"min": round(float(lm[cj, ci].min()), 3), "median": round(float(np.median(lm[cj, ci])), 3), "max": round(float(lm[cj, ci].max()), 3)},
        "geometry_added": False,
    }, indent=2))


if __name__ == "__main__":
    main()
