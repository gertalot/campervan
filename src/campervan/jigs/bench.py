"""Two plywood trays with a continuous hinge along the underside of the centre seam."""

from typing import Any

from build123d import Color, Compound, Location, Part, Plane, Rotation

from campervan.cad.cabinet_piano import HINGE_PROJECTION, piano_leaves
from campervan.cad.panels import panel

LENGTH, HALF_WIDTH = 1500, 500
PLY = 12
RAIL, HEIGHT = 19, 89
FOLDING_HALF = "Folding half"
PINE = Color(0.70, 0.53, 0.34)
PLYWOOD = Color(0.83, 0.69, 0.49)


def bench_half(name: str, left: float, hinge: Part) -> Compound:
    def board(
        label: str, x: float, y: float, z: float, width: float, length: float, height: float, color: Color = PINE
    ) -> Part:
        part = panel(width, length, height).moved(Location((left + x, y - LENGTH / 2, HINGE_PROJECTION + z)))
        part.label = label
        part.color = color
        return part

    return Compound(
        label=name,
        children=[
            board("Plywood top", 0, 0, HEIGHT, HALF_WIDTH, LENGTH, PLY, PLYWOOD),
            board("Left rail", 0, 0, 0, RAIL, LENGTH, HEIGHT),
            board("Right rail", HALF_WIDTH - RAIL, 0, 0, RAIL, LENGTH, HEIGHT),
            board("Near end", RAIL, 0, 0, HALF_WIDTH - 2 * RAIL, RAIL, HEIGHT),
            board("Far end", RAIL, LENGTH - RAIL, 0, HALF_WIDTH - 2 * RAIL, RAIL, HEIGHT),
            hinge,
        ],
    )


def build_bench() -> Compound:
    # The Y axis is the hinge pin. Start the two leaves flat against the bottom edges of the frames.
    pose = Plane(origin=(0, LENGTH / 2, 0), x_dir=(-1, 0, 0), z_dir=(0, -1, 0)).location
    fixed, moving = piano_leaves(LENGTH, 2 * HINGE_PROJECTION, pose)
    moving.location = Rotation(0, 180, 0) * pose
    return Compound(
        label="Bench",
        children=[
            bench_half("Fixed half", -HALF_WIDTH, fixed),
            bench_half(FOLDING_HALF, 0, moving),
        ],
    )


def bench_motions() -> dict[str, Any]:
    path = f"/Bench/{FOLDING_HALF}"
    return {
        "fold": {
            "position": 0,
            "drag": {"label": "Fold bench", "paths": [path]},
            "tracks": [{"path": path, "axis": "y", "kind": "rotation", "travel": 180}],
        }
    }
