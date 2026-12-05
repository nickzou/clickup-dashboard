"""The app icon: a dashboard of raised tiles on a gradient, standing upright,
turned 45 degrees to face left and seen from a little above.

    python3 scripts/icon.py public/favicon.svg            # rounded corners
    python3 scripts/icon.py icon-full.svg --bleed         # square, for iOS
    python3 scripts/icon.py icon-mask.svg --bleed --pad 14  # Android maskable

Prints the SVG to the path given. The PNGs in public/ are these rendered
with resvg (any SVG renderer will do): favicon-32 and icon-192/512 from the
rounded one, apple-touch-icon (180) from --bleed, icon-maskable-512 from
--bleed --pad 14, which keeps the tiles inside the maskable safe circle.
"""

import argparse
import math

GAP = 0.22
TILE_ROW = 2.3 + GAP
STAT_W = (6.0 - 3 * GAP) / 4

# A dashboard grid of wide tiles: a big chart panel with two cards beside
# it, and four stat cards along the bottom. Each tile: x, y, width, height
# on the board, and how far it stands out from it.
TILES = [
    (0, 0, 3.6, 2.3, 0.4),
    (3.6 + GAP, 0, 2.18, 1.04, 0.22),
    (3.6 + GAP, 1.04 + GAP, 2.18, 1.04, 0.62),
] + [
    (i * (STAT_W + GAP), TILE_ROW, STAT_W, 0.8, z)
    for i, z in enumerate([0.16, 0.5, 0.3, 0.42])
]
# Tile faces: two accents, the rest white.
FACES = {0: "magenta", 2: "cyan"}

TURN, LIFT = math.radians(45), math.radians(18)


# Board coordinates (x along it, y down it, z out of it toward the viewer's
# left) to the screen.
def project(x, y, z):
    wx = x * math.cos(TURN) - z * math.sin(TURN)
    wz = x * math.sin(TURN) + z * math.cos(TURN)
    return (wx, y * math.cos(LIFT) + wz * math.sin(LIFT))


# Draw a tile before any tile it sits behind. Tiles apart on both axes in
# opposite directions don't overlap on screen, so need no order.
def behind(a, b):
    ax = a[0] + a[2] <= b[0] + 1e-9
    ay = a[1] + a[3] <= b[1] + 1e-9
    bx = b[0] + b[2] <= a[0] + 1e-9
    by = b[1] + b[3] <= a[1] + 1e-9
    return (ax and not by) or (ay and not bx)


def draw_order(tiles):
    order, rest = [], list(range(len(tiles)))
    while rest:
        pick = next(
            (i for i in rest if not any(behind(tiles[o], tiles[i]) for o in rest if o != i)),
            rest[0],
        )
        order.append(pick)
        rest.remove(pick)
    return order


def svg(bleed: bool, pad: float) -> str:
    size = 64
    corners = [
        project(cx, cy, cz)
        for x, y, w, h, z in TILES
        for cx in (x, x + w)
        for cy in (y, y + h)
        for cz in (0, z)
    ]
    min_x, max_x = min(p[0] for p in corners), max(p[0] for p in corners)
    min_y, max_y = min(p[1] for p in corners), max(p[1] for p in corners)
    scale = (size - 2 * pad) / max(max_x - min_x, max_y - min_y)
    off_x = (size - (max_x - min_x) * scale) / 2 - min_x * scale
    off_y = (size - (max_y - min_y) * scale) / 2 - min_y * scale + 0.5

    def poly(points, fill):
        pts = " ".join(f"{p[0] * scale + off_x:.2f},{p[1] * scale + off_y:.2f}" for p in points)
        return f'<polygon points="{pts}" fill="url(#{fill})"/>'

    shapes = []
    for i in draw_order(TILES):
        x, y, w, h, z = TILES[i]
        P = project
        shapes.append(poly([P(x, y, 0), P(x + w, y, 0), P(x + w, y, z), P(x, y, z)], "top-side"))
        shapes.append(
            poly([P(x + w, y, 0), P(x + w, y + h, 0), P(x + w, y + h, z), P(x + w, y, z)], "right-side")
        )
        shapes.append(
            poly([P(x, y, z), P(x + w, y, z), P(x + w, y + h, z), P(x, y + h, z)], FACES.get(i, "white"))
        )

    def gradient(id_, top, bottom):
        return (
            f'<linearGradient id="{id_}" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient>'
        )

    rx = "" if bleed else ' rx="14"'
    return "\n".join(
        [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">',
            "<defs>",
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4338ca"/>'
            '<stop offset=".55" stop-color="#2563eb"/><stop offset="1" stop-color="#0891b2"/></linearGradient>',
            gradient("white", "#ffffff", "#e0e7ff"),
            gradient("cyan", "#a5f3fc", "#67e8f9"),
            gradient("magenta", "#f5b8fb", "#e070f0"),
            gradient("top-side", "#aab6fb", "#8293f5"),
            gradient("right-side", "#6670ee", "#4338ca"),
            "</defs>",
            f'<rect width="{size}" height="{size}"{rx} fill="url(#bg)"/>',
            *shapes,
            "</svg>",
            "",
        ]
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("out")
    parser.add_argument("--bleed", action="store_true", help="square, no rounded corners")
    parser.add_argument("--pad", type=float, default=3.5, help="space around the tiles, of 64")
    args = parser.parse_args()
    with open(args.out, "w") as f:
        f.write(svg(args.bleed, args.pad))
