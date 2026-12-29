"""Verify the shipped polygons and shared strokes. Requires Shapely 2.x."""
import gzip
import json
from pathlib import Path
import re
from collections import Counter
import shapely as sh

root = Path(__file__).resolve().parents[1]
world = json.loads(gzip.decompress((root / 'atlas/countries.bin').read_bytes()))
land = (root / 'annual/land.js').read_text(encoding='utf-8')
edges = Counter()
shapes = {}


def edge(a, b):
    return (a, b) if a < b else (b, a)


for code, (west, south, east, north, rings) in world.items():
    if code.endswith('_band'):
        continue
    paths = []
    for ring in rings:
        pts = list(zip(ring[::2], ring[1::2]))
        assert len(pts) >= 3 and len(ring) % 2 == 0, code
        pts.append(pts[0])
        paths.append(pts)
        edges.update(edge(a, b) for a, b in zip(pts, pts[1:]))
    lines = sh.MultiLineString(paths)
    region = sh.build_area(lines)
    assert region.is_valid and not region.is_empty, code
    assert region.bounds == (west, south, east, north), code
    assert abs(lines.length - region.length) < 1e-4, code
    shapes[code] = region

tree = sh.STRtree(list(shapes.values()))
codes = list(shapes)
for i, j in zip(*tree.query(list(shapes.values()), predicate='intersects')):
    if i < j:
        a, b = codes[i], codes[j]
        overlap = shapes[a].intersection(shapes[b]).area
        assert overlap == 0, (a, b, overlap)

districts = json.loads(gzip.decompress((root / 'atlas/districts.bin').read_bytes()))
for name, west, south, east, north, rings in districts['VNM']:
    if west < 1090000 or north > 180000:
        continue
    paths = [list(zip(ring[::2], ring[1::2])) for ring in rings]
    islands = sh.build_area(sh.MultiLineString([pts + pts[:1] for pts in paths]))
    assert islands.intersection(shapes['CHN']).area == 0, name

rendered = Counter()
for layer in ('COUNTRY', 'REGION', 'CEASE'):
    data = re.search('const TERRAIN_' + layer + '_LINES=(.*);', land)[1]
    for bounds, points in json.loads(data):
        pts = [(round(x * 10000), round(y * 10000)) for x, y in points]
        rendered.update(edge(a, b) for a, b in zip(pts, pts[1:]))
assert max(edges.values()) == 2
shared = Counter({k: 1 for k, count in edges.items() if count == 2})
assert rendered == shared, (len(rendered - shared), len(shared - rendered))
print(f'{len(shapes)} regions, no overlaps, {len(shared)} shared edges match the map')
