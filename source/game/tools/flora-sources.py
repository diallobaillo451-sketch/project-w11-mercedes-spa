"""Extract only the relevant CC0 maps from the user's ATLAS bundle.
Usage: python3 tools/flora-sources.py files.zip /tmp/atlas66
Then ATLAS_DIR=/tmp/atlas66 node tools/flora-atlas.mjs
For pavement append --road to the extraction command, then run
ATLAS_DIR=/tmp/atlas66 node tools/pavement-atlas.mjs
"""
import csv
import hashlib
import io
from pathlib import Path
import re
import sys
import zipfile

root = Path(sys.argv[2])
root.mkdir(exist_ok=True, parents=True)
prefix = 'ATLAS-Starter-Assets/'
maps = re.compile(r'(Bark001|Grass004|Ground023|Moss002|Ground031)_1K-JPG_(Color|NormalGL|Roughness|AmbientOcclusion)\.jpg')
lights = re.compile(r'(forest_slope|goegap|rural_asphalt_road|table_mountain_1|kloofendal_43d_clear|overcast_soil|autumn_park|shanghai_bund)_1k\.hdr')
if '--road' in sys.argv[3:]:
    maps = re.compile(r'(Asphalt015|Asphalt025B|Rubber004|Gravel022)_1K-JPG_(Color|Displacement|NormalGL|Roughness|AmbientOcclusion)\.jpg')
    lights = re.compile(r'(?!)')
with zipfile.ZipFile(sys.argv[1]) as outer:
    for entry in outer.infolist():
        if not entry.filename.endswith('.zip') or entry.file_size > 160_000_000:
            continue
        with zipfile.ZipFile(io.BytesIO(outer.read(entry))) as z:
            catalog = csv.DictReader(io.StringIO(z.read(prefix+'catalogue.csv').decode('utf-8-sig')))
            allowed = {r['identifiant_source'] for r in catalog if r['licence'].startswith('CC0')}
            checks = dict(line.split('  ',1)[::-1] for line in z.read(prefix+'SHA256SUMS.txt').decode().splitlines())
            for item in z.infolist():
                filename = Path(item.filename).name
                match = maps.fullmatch(filename) or lights.fullmatch(filename)
                if not match or item.file_size>6_000_000:
                    continue
                blob = z.read(item)
                digest = checks.get(item.filename.removeprefix(prefix))
                if match[1] not in allowed or hashlib.sha256(blob).hexdigest()!=digest:
                    raise ValueError(filename)
                (root/filename).write_bytes(blob)
                print(filename)
