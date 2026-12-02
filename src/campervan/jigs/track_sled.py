"""Straight tracks with a shared saw and sled. The saw sole is Z=0 in the seated pose."""

from math import floor
from typing import Any

from build123d import Axis, Color, Compound, Face, Location, Plane, RegularPolygon, SlotOverall, Solid

from campervan.jigs import JigSpec, ParallelGuideSpec, TrackSpec, rip_fence
from campervan.jigs.track_saw import (
    BLACK,
    BLADE,
    BLADE_X,
    KERF,
    LOWER_GUARD,
    MAX_CUT,
    OPENING_NEAR,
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

LAMINATE_THICKNESS = 8.0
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
TRACK_WIDTH = 180.0
GRIP_WIDTH, GRIP_THICKNESS = 75.0, 1.5
GRIP_OVERHANG = 2.0
ANGLE_RETURN, ANGLE_DROP, ANGLE_WALL, ANGLE_LENGTH = 20.0, 12.0, 1.4, 250.0
FENCE_SETBACK = 100.0  # From the far end of the track to the end of the horizontal leg
BOARD_BOTTOM = TRACK_TOP - LAMINATE_THICKNESS

ALUMINIUM = Color(0.74, 0.77, 0.79)
ZINC = Color(0.72, 0.71, 0.63)
LAMINATE = Color(0.68, 0.48, 0.31)
RUNNER = Color(0.52, 0.35, 0.21)
RUBBER = Color(0.16, 0.17, 0.18)

SLED = "Sled"
FRAME = "Laminate frame"
RUNNERS = "Guide runners"
SAW = "DeWalt DWE565-XE"
CLAMPS = "Clamp tabs"
CLAMP_ENDS = (("Rear", FRAME_REAR, 1), ("Front", SHOE_LENGTH + FIT, -1))
CLAMP_SIDES = (("wide side", -149.0, 1), ("narrow side", -10.0, -1))
PRESSURE_SCREW = "M6 × 15 pressure screw"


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
    for length in pieces_from_rear:
        rail = box_at(RAIL_X, y, TRACK_TOP, BAR_WIDTH, length, BAR_HEIGHT)
        rail = rail.fillet(0.5, rail.edges().filter_by(Axis.Y))
        bars.append(named(rail, f"{length:g} mm flat bar", ALUMINIUM))
        y += length
    return Compound(label="Guide bar", children=bars)


# Approximate CT-HW-DBLT90 display section. The product photo shows the stepped lips.
# Replace these dimensions with measurements of the extrusion before producing a cut list.
DOUBLE_HALF_WIDTH, DOUBLE_HEIGHT = 16.0, 12.0


def double_t_track(left: float, inner_y: float, outward: int, length: float) -> Solid:
    half, height = DOUBLE_HALF_WIDTH, DOUBLE_HEIGHT
    # Walk around the material: the first slot opens up, the second opens down.
    slot_side = [(0, height), (3, height), (3, height - 2), (1.6, height - 2),
                 (1.6, 3), (3, 3), (3, 1.6), (half - 3, 1.6), (half - 3, 3),
                 (half - 1.6, 3), (half - 1.6, height - 2), (half - 3, height - 2),
                 (half - 3, height)]
    perimeter = [*slot_side, (2 * half, height),
                 *((2 * half - s, height - z) for s, z in slot_side), (0, 0)]
    profile = side_outline(left, [(inner_y + outward * s, TRACK_TOP + z) for s, z in perimeter])
    return Solid.extrude(Face(profile), (length, 0, 0))


def grip_strips(left: float, y: float, length: float, suffix: str = "") -> list[Solid]:
    strips = []
    for x, label in ((left, "Outer grip strip"), (CUT_EDGE - GRIP_WIDTH, "Trimmed edge strip")):
        strip = box_at(x, y, BOARD_BOTTOM - GRIP_THICKNESS, GRIP_WIDTH, length, GRIP_THICKNESS)
        strips.append(named(strip, label + suffix, RUBBER))
    return strips


def guide_track(spec: JigSpec) -> Compound:
    parts: list[Solid | Compound] = []
    if isinstance(spec, ParallelGuideSpec):
        left = CUT_EDGE - TRACK_WIDTH
        bar_y = FRAME_REAR - FIT
        gap = SLED_LENGTH + 2 * FIT
        board_y = bar_y - DOUBLE_HALF_WIDTH
        sections = (gap + 2 * DOUBLE_HALF_WIDTH,)
        bars = (gap,)
        for end, inner_y, outward in (("Rear", bar_y, -1), ("Front", bar_y + gap, 1)):
            rail = double_t_track(left, inner_y, outward, spec.cross_rail_length)
            parts.append(named(rail, f"{end} double T-track", ALUMINIUM))
        parts.append(rip_fence.rip_fence(
            bar_y - 1.5 * DOUBLE_HALF_WIDTH, bar_y + gap + 1.5 * DOUBLE_HALF_WIDTH,
            FENCE_SIDE_TOOTH + rip_fence.INITIAL_WIDTH, TRACK_TOP,
        ))
    else:
        left = CUT_EDGE - GRIP_OVERHANG - TRACK_WIDTH
        board_y = bar_y = FRAME_REAR
        sections = spec.board_lengths
        bars = spec.bar_lengths

    length = sum(sections)
    if isinstance(spec, TrackSpec) and spec.t_square:
        fence_end = board_y + length - FENCE_SETBACK
        parts.append(named(square_fence(fence_end), "250 mm square fence", ALUMINIUM))
        parts.extend(grip_strips(left, board_y, fence_end - ANGLE_RETURN - board_y))
        parts.extend(grip_strips(left, fence_end, FENCE_SETBACK, " (far end)"))
    else:
        parts.extend(grip_strips(left, board_y, length))
    parts.append(guide_rib(bars, bar_y))

    boards = []
    for i, section in enumerate(sections, start=1):
        board = box_at(left, board_y, BOARD_BOTTOM, TRACK_WIDTH, section, LAMINATE_THICKNESS)
        label = "Laminate base" if isinstance(spec, ParallelGuideSpec) else f"{section} mm laminate track"
        if len(sections) > 1:
            label += f" section {i}"
        boards.append(named(board, label, LAMINATE))
        board_y += section
    return Compound(label="Track", children=[*boards, *parts])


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
    # Keep 10 mm from the teeth on the track side. Align the other side with the shoe opening.
    slot_left, slot_right = CUT_EDGE - 10, -OPENING_NEAR
    slot_rear, slot_front = 20.0, SHOE_LENGTH - 48
    slot = SlotOverall(slot_front - slot_rear, slot_right - slot_left, rotation=90)
    centre = Location(((slot_left + slot_right) / 2, (slot_rear + slot_front) / 2, TRACK_TOP))
    inner -= Solid.extrude(slot.faces()[0], (0, 0, LAMINATE_THICKNESS)).moved(centre)
    runner_parts = {"wide side": outer, "narrow side": inner}

    members, inserts, clamps = [], [], []
    side_length = SHOE_LENGTH + 2 * FIT
    for side, x in (("Wide", FRAME_LEFT), ("Narrow", FIT)):
        rail = box_at(x, -FIT, 0, FRAME_WIDTH, side_length, LAMINATE_THICKNESS)
        members.append(named(rail, f"{side} side rail", LAMINATE))

    seat_floor = LAMINATE_THICKNESS - INSERT_LENGTH
    screw = socket_screw()
    pivot_tip = LAMINATE_THICKNESS + TAB_THICKNESS - SCREW_LENGTH
    for end, y, inward in CLAMP_ENDS:
        rail = box_at(FRAME_LEFT, y, 0, FRAME_OFFSET - FRAME_LEFT, FRAME_WIDTH, LAMINATE_THICKNESS)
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
            tab = box_at(-TAB_WIDTH / 2, tab_y, LAMINATE_THICKNESS, TAB_WIDTH, TAB_LENGTH, TAB_THICKNESS)
            tab -= Solid.make_cylinder(3.3, TAB_THICKNESS, Plane(origin=(0, 0, LAMINATE_THICKNESS)))
            # Show the tapped hole at the major diameter, like the insert bore.
            tab -= Solid.make_cylinder(3, TAB_THICKNESS, Plane(origin=(0, pressure_y, LAMINATE_THICKNESS)))
            clamp = Compound(label=label, children=[
                named(tab, "Aluminium tab", ALUMINIUM),
                named(screw.moved(Location((0, 0, pivot_tip))), "M6 × 15 pivot screw", BLACK),
                named(screw.moved(Location((0, pressure_y, STEEL))), PRESSURE_SCREW, BLACK),
            ])
            clamp.location = Location((cx, cy, 0))
            clamps.append(clamp)
        members.append(named(rail, f"{end} rail", LAMINATE))

    frame = Compound(label=FRAME, children=[*members, Compound(label="Taskmaster inserts 0035526", children=inserts)])
    runners = Compound(
        label=RUNNERS,
        children=[
            named(runner_parts["wide side"], "Outer runner", RUNNER),
            named(runner_parts["narrow side"], "Inner runner", RUNNER),
        ],
    )
    sled = Compound(label=SLED, children=[runners, frame, Compound(label=CLAMPS, children=clamps), build_track_saw()])
    track = guide_track(spec)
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
    workpiece_z = BOARD_BOTTOM - GRIP_THICKNESS
    plunge["depthRange"] = [workpiece_z, workpiece_z + MAX_CUT]
    saw_lift_tracks: list[dict[str, Any]] = [{"path": saw, "axis": "z", "travel": 125}]
    # Show the released clamps from the first visible increment of saw lift.
    for end, _, inward in CLAMP_ENDS:
        for side, _, along_frame in CLAMP_SIDES:
            clamp = f"{sled}/{CLAMPS}/{end} {side}"
            for path, kind, closed, released in (
                (clamp, "rotation", 0, -90 * inward * along_frame),
                (f"{clamp}/{PRESSURE_SCREW}", "translation", STEEL, LAMINATE_THICKNESS + FIT),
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
        end_x = CUT_EDGE - TRACK_WIDTH + spec.cross_rail_length
        max_width = floor(end_x - FENCE_SIDE_TOOTH - rip_fence.THICKNESS - rip_fence.HEAD_LENGTH)
        width = motion("Move fence", [fence], [{"path": fence, "axis": "x", "travel": max_width}])
        width["position"] = 100 * rip_fence.INITIAL_WIDTH / max_width
        return {"rip_width": width, **motions}
    return motions
