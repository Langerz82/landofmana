"""Smooth the terrain edges of an existing Tiled map: re-pick the variant of every straight edge tile so the edge
lines up where tiles meet, on every terrain layer (grass, desert sand, dryground2, mud paths, dead grass, canyon,
... -- common/octo.smooth_terrain, the same pass the generators run before writing a map), and fill the ground
layer under see-through grass edges where the sand below would show through (common/octo.fill_under_edges, also
run by the generators). The file's own formatting is kept (only the layers' numbers change).

    python smooth_edges.py map3                 # tools/maps/data/map3.json, every terrain layer
    python smooth_edges.py map3 --only-bad      # only runs with a visibly uneven joint (fewer changes)
    python smooth_edges.py map2 --dry-run       # just report
    python smooth_edges.py map1 --layer grass   # one layer only (--family to force its edge set)

Then split/convert the map as usual (python split.py map1 --section 256 --convert, or node run.js ../data/map3.json
in tools/maps/converter for a map that isn't split) so the game's copies get the change.
"""
import os, re, sys, json, argparse
import numpy as np
from scipy import ndimage
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'common'))
from octo import FAM, smooth_joints, smooth_terrain, tile_alpha, fill_under_edges, SMOOTH_SKIP
from paths import data

ap = argparse.ArgumentParser(description='Smooth terrain edges in a Tiled map')
ap.add_argument('map', help='map name in tools/maps/data (e.g. map3) or a path to a Tiled .json map')
ap.add_argument('--layer', action='append', help='only this tile layer (repeatable; default: every terrain layer)')
ap.add_argument('--family', help='with one --layer: use this edge family in common/octo.py FAM (default: any found)')
ap.add_argument('--only-bad', action='store_true', help='only change runs with a joint more than 3 pixels off')
ap.add_argument('--no-fill', action='store_true', help='do not fill the ground layer under see-through grass edges')
ap.add_argument('--dry-run', action='store_true', help='report only, do not write')
args = ap.parse_args()
src = args.map if args.map.endswith('.json') else data(args.map + '.json')

text = open(src, 'rb').read().decode('utf-8')
d = json.loads(text); W, H = d['width'], d['height']
tl = {l['name']: l for l in d['layers'] if l['type'] == 'tilelayer'}
for nm in args.layer or []:
    if nm not in tl: sys.exit(f'{src} has no tile layer "{nm}"')
grab = lambda nm: np.array(tl[nm]['data'], np.int64).reshape(H, W)
names = args.layer or [nm for nm in tl if nm not in SMOOTH_SKIP]
grids = {nm: grab(nm) for nm in names}
befores = {nm: g.copy() for nm, g in grids.items()}
alpha = tile_alpha(data('tilesheet.png'))
fams = {args.family: FAM[args.family]} if args.family else FAM
sides = np.array(sorted({int(v) for F in fams.values() for k in ('T', 'B', 'L', 'R') for v in F[k]}))

def bad_joints(g):
    edge = np.isin(g, sides); n = 0
    for y, x in zip(*np.nonzero(edge[:-1] | edge[1:])):
        a, b = g[y, x], g[y + 1, x]
        if a and b and (alpha(a)[-1] ^ alpha(b)[0]).sum() > 3: n += 1
    for y, x in zip(*np.nonzero(edge[:, :-1] | edge[:, 1:])):
        a, b = g[y, x], g[y, x + 1]
        if a and b and (alpha(a)[:, -1] ^ alpha(b)[:, 0]).sum() > 3: n += 1
    return n

terrain = [nm for nm, g in grids.items() if np.isin(g, sides).any()]
b0 = {nm: bad_joints(grids[nm]) for nm in terrain}
# canyon's glow rim round lava is matched by colour in the generators (match_joints): leave those runs alone
avoid = {'canyon': ndimage.binary_dilation(grab('lava') != 0, np.ones((3, 3), bool))} if 'lava' in tl else None
changed = smooth_terrain({nm: grids[nm] for nm in terrain}, alpha, avoid=avoid, fams=fams, only_bad=args.only_bad, skip=())
print(f'{src}:')
for nm in terrain:
    print(f'  {nm}: uneven joints {b0[nm]} -> {bad_joints(grids[nm])}, {changed.get(nm, 0)} tiles re-picked')
layers = {nm: (befores[nm], grids[nm]) for nm in terrain}
if not args.no_fill and 'grass' in grids and {'ground', 'sand'} <= set(tl):
    ground = grab('ground'); g0 = ground.copy()
    k = fill_under_edges(grids['grass'], ground, grab('sand'), tile_alpha(data('tilesheet.png'), threshold=254), covers=[grab(nm) for nm in ('water', 'lakes') if nm in tl])
    print(f'  ground filled under see-through grass edges: {k}')
    if k: layers['ground'] = (g0, ground)
if args.dry_run or all((a == b).all() for a, b in layers.values()): sys.exit()

# put the new numbers into each layer's own "data":[...] array, keeping the file's whitespace and line breaks
for name, (old, new) in layers.items():
    if (old == new).all(): continue
    m = re.search(r'"name"\s*:\s*"' + re.escape(name) + '"', text)
    i = text.rfind('"data"', 0, m.start()); a = text.index('[', i); b = text.index(']', a)
    if [int(v) for v in re.findall(r'\d+', text[a:b])] != old.reshape(-1).tolist():
        sys.exit(f'could not find the {name} layer data in the file; nothing written')
    it = iter(new.reshape(-1).tolist())
    text = text[:a] + re.sub(r'\d+', lambda _: str(next(it)), text[a:b]) + text[b:]
open(src, 'wb').write(text.encode('utf-8'))
print('  written')
