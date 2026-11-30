"""Straight tracks with a shared saw and sled. The saw sole is Z=0 in the seated pose."""

from math import floor
from typing import Any

from build123d import Axis, Color, Compound, Face, Location, Plane, RegularPolygon, Solid

from campervan.jigs import JigSpec, ParallelGuideSpec, TrackSpec, rip_fence
from campervan.jigs.track_saw import (
    BLACK,
    BLADE,
    BLADE_X,
    KERF,
    LOWER_GUARD,
    MAX_CUT,
    PLUNGE_HEAD,
    SHOE_LENGTH,
    SHOE_WIDTH,
    STEEL,
    box_at,
    build_track_saw,
    guard_angle,
    named,
    plunge_angle,
    side_outline,
)

MDF_THICKNESS, LAMINATE_THICKNESS = 12.0, 8.0
FRAME_WIDTH, FIT = 20.0, 0.25
INSERT_LENGTH = 13.0
# Smooth display envelope. Its diameter is not a pilot-hole specification.
INSERT_DISPLAY_DIAMETER = 10.0
TAB_LENGTH, TAB_WIDTH, TAB_THICKNESS = 40.0, 20.0, 3.0
TAB_END_MARGIN = 7.0  # Hole centre to the nearest short edge
SCREW_LENGTH = 15.0
FRAME_OFFSET = FRAME_WIDTH + FIT
FRAME_LEFT, FRAME_REAR = -SHOE_WIDTH - FRAME_OFFSET, -FRAME_OFFSET
SLED_LENGTH = SHOE_LENGTH + 2 * FRAME_OFFSET
BAR_WIDTH, BAR_HEIGHT, RAIL_X = 20.0, 3.0, -131.0
SIDE_GAP = 0.2
TRACK_TOP = -LAMINATE_THICKNESS
CUT_EDGE = BLADE_X - KERF / 2
FENCE_SIDE_TOOTH = CUT_EDGE + KERF
TRACK_LEFT = FRAME_LEFT - 20.0
GRIP_WIDTH, GRIP_THICKNESS = 40.0, 3.0
ANGLE_RETURN, ANGLE_DROP, ANGLE_WALL, ANGLE_LENGTH = 20.0, 12.0, 1.4, 250.0
FENCE_SETBACK = 100.0  # From the far end of the track to the end of the horizontal leg
BOARD_BOTTOM = TRACK_TOP - LAMINATE_THICKNESS

ALUMINIUM = Color(0.74, 0.77, 0.79)
MDF = Color(0.64, 0.50, 0.34)
ZINC = Color(0.72, 0.71, 0.63)
LAMINATE = Color(0.68, 0.48, 0.31)
RUNNER = Color(0.52, 0.35, 0.21)
EVA = Color(0.16, 0.17, 0.18)

SLED = "Sled"
FRAME = "MDF frame"
RUNNERS = "Guide runners"
SAW = "DeWalt DWE565-XE"
CLAMPS = "Clamp tabs"
CLAMP_ENDS = (("Rear", FRAME_REAR, 1), ("Front", SHOE_LENGTH + FIT, -1))
CLAMP_SIDES = (("wide side", -149.0, 1), ("narrow side", -10.0, -1))
PRESSURE_SCREW = "M6 × 15 pressure screw"


def universal_t_track(length: int) -> Solid:
    """Surface-mounted aluminium section from the supplied inch drawing."""
    inch = 25.4
    width = 3 / 4 * inch
    step = 3 / 32 * inch
    track = box_at(TRACK_LEFT, FRAME_REAR, TRACK_TOP, width, length, 3 / 8 * inch)
    # From the floor up: lower recess, wide bolt-head slot, narrow mouth.
    for level, fraction in enumerate((7 / 16, 9 / 16, 3 / 8), start=1):
        slot = fraction * inch
        track -= box_at(TRACK_LEFT + (width - slot) / 2, FRAME_REAR, TRACK_TOP + level * step, slot, length, step)
    return track


def square_fence(end_y: float) -> Solid:
    underside = BOARD_BOTTOM
    saw_face_y = end_y - ANGLE_RETURN
    section = side_outline(CUT_EDGE, [
        (saw_face_y, underside),
        (end_y, underside),
        (end_y, underside - ANGLE_WALL),
        (saw_face_y + ANGLE_WALL, underside - ANGLE_WALL),
        (saw_face_y + ANGLE_WALL, underside - ANGLE_DROP),
        (saw_face_y, underside - ANGLE_DROP),
    ])
    return Solid.extrude(Face(section), (-ANGLE_LENGTH, 0, 0))


def guide_rib(pieces_from_rear: tuple[float, ...], y: float) -> Compound:
    bars = []
    for layer, (label, pieces) in enumerate((
        ("Lower bar", pieces_from_rear), ("Upper bar", pieces_from_rear[::-1]),
    )):
        bar_y = y
        for piece in pieces:
            rail = box_at(RAIL_X, bar_y, TRACK_TOP + layer * BAR_HEIGHT, BAR_WIDTH, piece, BAR_HEIGHT)
            rail = rail.fillet(0.5, rail.edges().filter_by(Axis.Y))
            name = f"{label} – {piece} mm" if len(pieces) > 1 else label
            bars.append(named(rail, name, ALUMINIUM))
            bar_y += piece
    return Compound(label="Guide bar", children=bars)


# Approximate CT-HW-DBLT90 display section. The product photo shows the stepped lips.
# Replace these dimensions with measurements of the extrusion before producing a cut list.
DOUBLE_HALF_WIDTH, DOUBLE_HEIGHT = 16.0, 12.0


def double_t_track(inner_y: float, outward: int, length: float) -> Solid:
    half, height = DOUBLE_HALF_WIDTH, DOUBLE_HEIGHT
    # Walk around the material: the first slot opens up, the second opens down.
    slot_side = [(0, height), (3, height), (3, height - 2), (1.6, height - 2),
                 (1.6, 3), (3, 3), (3, 1.6), (half - 3, 1.6), (half - 3, 3),
                 (half - 1.6, 3), (half - 1.6, height - 2), (half - 3, height - 2),
                 (half - 3, height)]
    perimeter = [*slot_side, (2 * half, height),
                 *((2 * half - s, height - z) for s, z in slot_side), (0, 0)]
    profile = side_outline(TRACK_LEFT, [(inner_y + outward * s, TRACK_TOP + z) for s, z in perimeter])
    return Solid.extrude(Face(profile), (length, 0, 0))


def parallel_track(spec: ParallelGuideSpec) -> Compound:
    gap = SLED_LENGTH + 2 * FIT
    rear = FRAME_REAR - FIT
    board_length = gap + 2 * DOUBLE_HALF_WIDTH
    board = box_at(TRACK_LEFT, rear - DOUBLE_HALF_WIDTH, BOARD_BOTTOM,
                   CUT_EDGE - TRACK_LEFT, board_length, LAMINATE_THICKNESS)
    return Compound(label="Track", children=[
        named(board, "Laminate base", LAMINATE),
        guide_rib((gap,), rear),
        named(double_t_track(rear, -1, spec.cross_rail_length), "Rear double T-track", ALUMINIUM),
        named(double_t_track(rear + gap, 1, spec.cross_rail_length), "Front double T-track", ALUMINIUM),
        rip_fence.rip_fence(rear - 1.5 * DOUBLE_HALF_WIDTH, rear + gap + 1.5 * DOUBLE_HALF_WIDTH,
                            FENCE_SIDE_TOOTH + rip_fence.INITIAL_WIDTH, TRACK_TOP),
    ])


def guide_track(spec: TrackSpec) -> Compound:
    x, y = TRACK_LEFT, FRAME_REAR
    length = spec.length
    parts: list[Solid | Compound] = []
    board_y = y
    for i, section in enumerate(spec.board_lengths, start=1):
        board = box_at(x, board_y, BOARD_BOTTOM, CUT_EDGE - x, section, LAMINATE_THICKNESS)
        label = f"{section} mm laminate track"
        if len(spec.board_lengths) > 1:
            label += f" section {i}"
        parts.append(named(board, label, LAMINATE))
        board_y += section
    grip_sections = [(y, float(length), "")]
    if spec.t_square:
        fence_end = y + length - FENCE_SETBACK
        parts.append(named(universal_t_track(length), "Universal T-track", ALUMINIUM))
        parts.append(named(square_fence(fence_end), "250 mm square fence", ALUMINIUM))
        grip_sections = [(y, fence_end - ANGLE_RETURN - y, ""), (fence_end, FENCE_SETBACK, " (far end)")]
    parts.append(guide_rib(spec.lower_bar_lengths, y))
    for start, label in (
        (x, "Outer grip strip"),
        (RAIL_X + (BAR_WIDTH - GRIP_WIDTH) / 2, "Centre grip strip"),
        (CUT_EDGE - GRIP_WIDTH, "Trimmed edge strip"),
    ):
        for grip_y, grip_length, suffix in grip_sections:
            strip = box_at(start, grip_y, BOARD_BOTTOM - GRIP_THICKNESS, GRIP_WIDTH, grip_length, GRIP_THICKNESS)
            parts.append(named(strip, label + suffix, EVA))
    return Compound(label="Track", children=parts)


def socket_screw() -> Solid:
    """M6 × 15 socket screw, with its tip at Z=0 and a nominal thread envelope."""
    shank = Solid.make_cylinder(3, SCREW_LENGTH)
    head = Solid.make_cylinder(5, 6, Plane(origin=(0, 0, SCREW_LENGTH)))
    socket = Solid.extrude(RegularPolygon(5 / 3**0.5, 6).faces()[0], (0, 0, 3))
    return (head.fuse(shank) - socket.moved(Location((0, 0, SCREW_LENGTH + 3)))).solid()


def build_track_assembly(spec: JigSpec) -> Compound:
    outer = box_at(FRAME_LEFT, FRAME_REAR, TRACK_TOP, RAIL_X - SIDE_GAP - FRAME_LEFT, SLED_LENGTH, LAMINATE_THICKNESS)
    inner_left = RAIL_X + BAR_WIDTH + SIDE_GAP
    inner = box_at(inner_left, FRAME_REAR, TRACK_TOP, FRAME_OFFSET - inner_left, SLED_LENGTH, LAMINATE_THICKNESS)
    # Keep full-width ends under the shoe corners and the two narrow-side pivots.
    # The middle edge clears the photo-based guard shell by 1 mm.
    relief_x = CUT_EDGE - 10
    relief_rear, relief_front = 20.0, SHOE_LENGTH - 48
    inner -= box_at(
        relief_x, relief_rear, TRACK_TOP, FRAME_OFFSET - relief_x, relief_front - relief_rear, LAMINATE_THICKNESS
    )
    runner_parts = {"wide side": outer, "narrow side": inner}

    members, inserts, clamps = [], [], []
    inner_width = SHOE_WIDTH + 2 * FIT
    for side, x in (("Wide", FRAME_LEFT), ("Narrow", FIT)):
        rail = box_at(x, FRAME_REAR, 0, FRAME_WIDTH, SLED_LENGTH, MDF_THICKNESS)
        members.append(named(rail, f"{side} side rail", MDF))

    seat_floor = MDF_THICKNESS - INSERT_LENGTH
    screw = socket_screw()
    pivot_tip = MDF_THICKNESS + TAB_THICKNESS - SCREW_LENGTH
    for end, y, inward in CLAMP_ENDS:
        rail = box_at(-SHOE_WIDTH - FIT, y, 0, inner_width, FRAME_WIDTH, MDF_THICKNESS)
        cy = y + FRAME_WIDTH / 2
        for side, cx, _ in CLAMP_SIDES:
            axis = Plane(origin=(cx, cy, seat_floor))
            seat = Solid.make_cylinder(INSERT_DISPLAY_DIAMETER / 2, INSERT_LENGTH, axis)
            rail -= seat
            runner_parts[side] -= seat
            insert = seat - Solid.make_cylinder(3, INSERT_LENGTH, axis)
            label = f"{end} {side}"
            inserts.append(named(insert, f"{label} M6 × 13 insert", ZINC))

            pressure_y = inward * (TAB_LENGTH - 2 * TAB_END_MARGIN)
            tab_y = min(0.0, pressure_y) - TAB_END_MARGIN
            tab = box_at(-TAB_WIDTH / 2, tab_y, MDF_THICKNESS, TAB_WIDTH, TAB_LENGTH, TAB_THICKNESS)
            tab -= Solid.make_cylinder(3.3, TAB_THICKNESS, Plane(origin=(0, 0, MDF_THICKNESS)))
            # Show the tapped hole at the major diameter, like the insert bore.
            tab -= Solid.make_cylinder(3, TAB_THICKNESS, Plane(origin=(0, pressure_y, MDF_THICKNESS)))
            clamp = Compound(label=label, children=[
                named(tab, "Aluminium tab", ALUMINIUM),
                named(screw.moved(Location((0, 0, pivot_tip))), "M6 × 15 pivot screw", BLACK),
                named(screw.moved(Location((0, pressure_y, STEEL))), PRESSURE_SCREW, BLACK),
            ])
            clamp.location = Location((cx, cy, 0))
            clamps.append(clamp)
        members.append(named(rail, f"{end} rail", MDF))

    frame = Compound(label=FRAME, children=[*members, Compound(label="Taskmaster inserts 0035526", children=inserts)])
    runners = Compound(
        label=RUNNERS,
        children=[
            named(runner_parts["wide side"], "Outer runner", RUNNER),
            named(runner_parts["narrow side"], "Inner runner", RUNNER),
        ],
    )
    sled = Compound(label=SLED, children=[runners, frame, Compound(label=CLAMPS, children=clamps), build_track_saw()])
    track = parallel_track(spec) if isinstance(spec, ParallelGuideSpec) else guide_track(spec)
    return Compound(label=spec.title, children=[track, sled])


def sled_motions(spec: JigSpec) -> dict[str, Any]:
    sled = f"/{spec.title}/{SLED}"
    saw = f"{sled}/{SAW}"

    def motion(label: str, paths: list[str], tracks: list[dict[str, Any]]) -> dict[str, Any]:
        return {"position": 0, "drag": {"label": label, "paths": paths}, "tracks": tracks}

    head = f"{saw}/{PLUNGE_HEAD}"
    depths = range(int(MAX_CUT) + 1)
    head_angles = [[100 * d / MAX_CUT, plunge_angle(d)] for d in depths]
    plunge = motion(
        "Plunge blade",
        [f"{head}/Motor and handles"],
        [
            {"path": head, "axis": "x", "kind": "rotation", "keyframes": head_angles},
            {
                "path": f"{head}/{BLADE}",
                "axis": "x",
                "kind": "rotation",
                "keyframes": [[percent, -angle] for percent, angle in head_angles],
            },
            {
                "path": f"{head}/Guards/{LOWER_GUARD}",
                "axis": "x",
                "kind": "rotation",
                "keyframes": [[100 * d / MAX_CUT, guard_angle(d)] for d in depths],
            },
        ],
    )
    workpiece_z = BOARD_BOTTOM if isinstance(spec, ParallelGuideSpec) else BOARD_BOTTOM - GRIP_THICKNESS
    plunge["depthRange"] = [workpiece_z, workpiece_z + MAX_CUT]
    saw_lift_tracks: list[dict[str, Any]] = [{"path": saw, "axis": "z", "travel": 125}]
    # Show the released clamps from the first visible increment of saw lift.
    for end, _, inward in CLAMP_ENDS:
        for side, _, along_frame in CLAMP_SIDES:
            clamp = f"{sled}/{CLAMPS}/{end} {side}"
            for path, kind, closed, released in (
                (clamp, "rotation", 0, -90 * inward * along_frame),
                (f"{clamp}/{PRESSURE_SCREW}", "translation", STEEL, MDF_THICKNESS + FIT),
            ):
                saw_lift_tracks.append({
                    "path": path, "axis": "z", "kind": kind, "interpolation": "step",
                    "keyframes": [[0, closed], [0.01, released]],
                })
    motions = {
        "plunge": plunge,
        "saw_lift": motion(
            "Lift saw",
            [f"{saw}/Baseplate", f"{head}/{BLADE}", f"{head}/Guards"],
            saw_lift_tracks,
        ),
        "sled_lift": motion(
            "Lift sled and saw", [f"{sled}/{FRAME}", f"{sled}/{CLAMPS}"], [{"path": sled, "axis": "z", "travel": 95}]
        ),
    }
    if isinstance(spec, TrackSpec):
        motions["slide"] = motion(
            "Slide along track",
            [f"{sled}/{RUNNERS}"],
            [{"path": sled, "axis": "y", "travel": spec.length - SLED_LENGTH}],
        )
    else:
        fence = f"/{spec.title}/Track/{rip_fence.RIP_FENCE}"
        end_x = TRACK_LEFT + spec.cross_rail_length
        max_width = floor(end_x - FENCE_SIDE_TOOTH - rip_fence.THICKNESS - rip_fence.HEAD_LENGTH)
        width = motion("Move fence", [fence], [{"path": fence, "axis": "x", "travel": max_width}])
        width["position"] = 100 * rip_fence.INITIAL_WIDTH / max_width
        return {"rip_width": width, **motions}
    return motions
