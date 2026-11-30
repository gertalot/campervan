"""DeWalt DWE565-XE with a fixed shoe and a head that pivots for depth adjustment.

The origin is the rear corner of the narrow side, on the underside of the shoe.
X increases to the operator's right, Y goes forward, and Z goes up. Units are mm.
"""

from math import asin, atan2, cos, degrees, hypot, radians, sin

from build123d import Axis, Color, Compound, Edge, Face, Location, Plane, Solid, VectorLike, Wire

# Owner's measurements. Offsets increase inwards from the narrow edge.
SHOE_WIDTH, SHOE_LENGTH, STEEL, LIP_TOP = 167.0, 298.5, 4.0, 6.0
OPENING_NEAR, OPENING_FAR = 19.0, 85.0
BLADE_OFFSET, BLADE_DIAMETER, KERF = 40.0, 184.0, 2.0
ANCHOR_NEAR, ANCHOR_FAR = 29.0, 92.0

# The offset denotes the centre of the cut. The photos supply the other two coordinates.
BLADE_X = -BLADE_OFFSET
ARBOR_Y, ARBOR_Z = 141.0, 80.0
PIVOT_Y, PIVOT_Z = 258.0, 23.0
MAX_CUT = 65.0  # DWE565-XE manual, blade perpendicular to the shoe.
PLUNGE_HEAD = "Pivoting saw head"
LOWER_GUARD = "Lower guard and lever"
BLADE = "184 mm Diablo blade"


STEEL_GREY = Color(0.63, 0.66, 0.66)
CAST = Color(0.55, 0.57, 0.56)
YELLOW = Color(0.98, 0.68, 0.055)
BLACK = Color(0.11, 0.12, 0.12)
RED = Color(0.72, 0.035, 0.10)

Point = tuple[float, float, float]


def plunge_angle(projection: float) -> float:
    """Rotate the head until the cutting circle projects this far below the shoe."""
    run, rise = PIVOT_Y - ARBOR_Y, ARBOR_Z - PIVOT_Z
    arbor_height = BLADE_DIAMETER / 2 - projection
    return degrees(atan2(rise, run) - asin((arbor_height - PIVOT_Z) / hypot(run, rise)))


def guard_angle(projection: float) -> float:
    """Illustrative guard travel. The physical guard angle has not been measured."""
    return -145 * min(projection / 50, 1)


def named(shape: Solid, label: str, colour: Color) -> Solid:
    shape.label, shape.color = label, colour
    return shape


def outline(points: list[Point], radius: float = 0) -> Wire:
    wire = Wire.make_polygon(points)
    return wire.fillet_2d(radius, wire.vertices()) if radius else wire


def side_outline(x: float, points: list[tuple[float, float]], radius: float = 0) -> Wire:
    return outline([(x, y, z) for y, z in points], radius)


def box_at(x: float, y: float, z: float, w: float, d: float, h: float, radius: float = 0) -> Solid:
    block = Solid.make_box(w, d, h)
    if radius:
        block = block.fillet(radius, block.edges())
    return block.moved(Location((x, y, z)))


def shaft(x: float, y: float, z: float, radius: float, length: float) -> Solid:
    return Solid.make_cylinder(radius, length, Plane(origin=(x, y, z), z_dir=(1, 0, 0)))


def shoe() -> Compound:
    rise = LIP_TOP - STEEL
    # A side section preserves the flat sole and gives only the last 12 mm an upward bend.
    side = side_outline(
        0,
        [
            (0, 0),
            (SHOE_LENGTH - 12, 0),
            (SHOE_LENGTH, rise),
            (SHOE_LENGTH, LIP_TOP),
            (SHOE_LENGTH - 12, STEEL),
            (0, STEEL),
        ],
    )
    plate = Solid.extrude(Face(side), (-SHOE_WIDTH, 0, 0))
    plan = outline([(0, 0, -1), (0, SHOE_LENGTH, -1), (-SHOE_WIDTH, SHOE_LENGTH, -1), (-SHOE_WIDTH, 0, -1)], 3)
    trimmed = plate & Solid.extrude(Face(plan), (0, 0, LIP_TOP + 2))
    if trimmed is None:
        raise ValueError("The shoe profile must intersect its footprint.")
    plate = trimmed.solid()

    # The wide wall steps out beside the gearbox. Stations come from the underside photo.
    aperture = [
        (OPENING_NEAR, 18),
        (73, 18),
        (80, 78),
        (OPENING_FAR, 91),
        (OPENING_FAR, 166),
        (82, 178),
        (77, 242),
        (OPENING_NEAR, 242),
    ]
    hole = outline([(-offset, y, -1) for offset, y in aperture], 9)
    plate -= Solid.extrude(Face(hole), (0, 0, 8))
    plate -= box_at(-52, 240, -1, 11, 5, 8)
    plate -= box_at(-118, 269, -1, 26, 4, 8)
    plate -= box_at(BLADE_X - 1.5, SHOE_LENGTH - 3, -1, 3, 4, 9)
    for offset, y in ((146, 49), (141, 219)):
        plate -= Solid.make_cylinder(7, 8, Plane(origin=(-offset, y, -1)))

    foot = box_at(-ANCHOR_FAR, 4, STEEL, ANCHOR_FAR - ANCHOR_NEAR, 14, 3, 1)
    # The narrow upright sits behind the blade and reaches the depth clamp on the gearbox.
    stay = Solid.extrude(Face(side_outline(-62, [(5, 6), (16, 6), (55, 87), (46, 99), (36, 94)], 3)), (3, 0, 0))
    stay -= Solid.extrude(Face(side_outline(-63, [(17, 24), (21, 22), (48, 84), (44, 87)], 1.8)), (5, 0, 0))
    front_foot = box_at(-108, 246, STEEL, 75, 27, 5, 2)
    bevel_axis = Axis((-46, 262, 8), (0, 1, 0))
    quadrant = Solid.revolve(
        Face(outline([(-106, 262, 8), (-89, 262, 8), (-89, 265, 8), (-106, 265, 8)])), 87, bevel_axis
    )
    slot = Solid.revolve(Face(outline([(-100, 261, 8), (-95, 261, 8), (-95, 266, 8), (-100, 266, 8)])), 65, bevel_axis)
    quadrant -= slot.rotate(bevel_axis, 10)
    pivot = Solid.extrude(Face(side_outline(-62, [(246, 8), (267, 8), (267, 24), (258, 31), (249, 25)], 3)), (8, 0, 0))
    hardware = [
        named(foot, "Rear depth anchor", STEEL_GREY),
        named(stay, "Slotted depth stay", STEEL_GREY),
        named(shaft(-66, 12, 10, 6, 13), "Rear hinge pin", CAST),
        named(front_foot, "Front bevel bracket", STEEL_GREY),
        named(quadrant, "Slotted bevel quadrant", STEEL_GREY),
        named(pivot, "Front hinge", CAST),
        named(shaft(-68, PIVOT_Y, PIVOT_Z, 5, 18), "Front pivot pin", BLACK),
    ]
    # Countersunk rear screws are flush with the sole in the underside photograph.
    for number, offset in enumerate((36, 51, 86), 1):
        recess = Solid.make_cone(4.5, 2.5, 2, Plane(origin=(-offset, 10, 0)))
        plate -= recess
        screw = recess - box_at(-offset - 2, 9.5, -0.5, 4, 1, 1.5)
        hardware.append(named(screw, f"Rear anchor screw {number}", CAST))
    return Compound(label="Baseplate", children=[named(plate, "Pressed steel shoe", STEEL_GREY), *hardware])


def blade(angle: float) -> Compound:
    radius = BLADE_DIAMETER / 2
    tooth_points = []
    for index in range(60):
        for phase, r in ((0, radius), (1.4, radius - 0.3), (4.6, radius - 4.3)):
            a = radians(index * 6 + phase)
            tooth_points.append((BLADE_X - KERF / 2, ARBOR_Y + r * cos(a), ARBOR_Z + r * sin(a)))
    plane = Plane(origin=(BLADE_X - KERF / 2, ARBOR_Y, ARBOR_Z), z_dir=(1, 0, 0))
    root_radius = radius - 5
    tips = Solid.extrude(Face(outline(tooth_points), [Wire.make_circle(root_radius, plane)]), (KERF, 0, 0))
    web = shaft(BLADE_X - 0.8, ARBOR_Y, ARBOR_Z, root_radius, 1.6)
    web -= shaft(BLADE_X - 2, ARBOR_Y, ARBOR_Z, 10, 4)
    washer = shaft(BLADE_X + 0.8, ARBOR_Y, ARBOR_Z, 16, 3.5)
    head = side_outline(
        BLADE_X + 4.3, [(ARBOR_Y + 8 * cos(radians(a)), ARBOR_Z + 8 * sin(radians(a))) for a in range(0, 360, 60)]
    )
    return pivot_group(
        BLADE,
        [
            named(web, "Coated blade body", RED),
            named(tips, "60 tooth rim", STEEL_GREY),
            named(washer, "Outer flange", BLACK),
            named(Solid.extrude(Face(head), (5, 0, 0)), "Arbor bolt", BLACK),
        ],
        ARBOR_Y,
        ARBOR_Z,
        angle,
    )


def guard_shell(profile: list[tuple[float, float]], start: float, end: float) -> Solid:
    """Revolve the cast section (X, radius) about the arbor. Zero degrees points forward."""
    axis = Axis((BLADE_X, ARBOR_Y, ARBOR_Z), (1, 0, 0))
    wire = outline([(x, ARBOR_Y + r, ARBOR_Z) for x, r in profile])
    return Solid.revolve(Face(wire), end - start, axis).rotate(axis, start)


def guards() -> Compound:
    upper = guard_shell(
        [
            (-65, 92),
            (-65, 103),
            (-60, 110),
            (-32, 110),
            (-24, 104),
            (-23, 68),
            (-27, 68),
            (-30, 100),
            (-60, 100),
            (-61, 92),
        ],
        -25,
        157,
    )
    lower = guard_shell(
        [(-50, 94), (-49, 97), (-34, 97), (-29, 94), (-29, 69), (-32, 69), (-34, 93), (-47, 93), (-47, 89), (-50, 89)],
        145,
        290,
    )
    # The inner webs join each guard to its mounting boss behind the blade.
    upper_web = Solid.extrude(
        Face(
            side_outline(
                -65,
                [
                    (40, 78),
                    (53, 76),
                    (123, 66),
                    (152, 56),
                    (223, 49),
                    (242, 54),
                    (236, 95),
                    (199, 151),
                    (150, 180),
                    (88, 160),
                    (48, 124),
                ],
                7,
            )
        ),
        (4, 0, 0),
    )
    upper_web -= shaft(-66, ARBOR_Y, ARBOR_Z, 10.2, 6)
    upper = upper.fuse(upper_web).solid()
    lower_web = Solid.extrude(
        Face(side_outline(-50, [(47, 94), (51, 63), (114, 61), (152, 65), (155, 93), (124, 97), (78, 112)], 8)),
        (3, 0, 0),
    )
    lower_web -= shaft(-51, ARBOR_Y, ARBOR_Z, 17.3, 6)
    lower = lower.fuse(lower_web).solid()
    arm = Solid.extrude(Face(side_outline(-30, [(48, 122), (55, 126), (92, 106), (89, 98), (79, 98)], 3)), (8, 0, 0))
    hinge = Solid.extrude(
        Face(side_outline(-61, [(235, 46), (243, 33), (252, 17), (264, 18), (260, 35), (242, 60)], 4)), (7, 0, 0)
    )
    retracting = pivot_group(
        LOWER_GUARD,
        [named(lower, "Retracting lower guard", STEEL_GREY), named(arm, "Guard lever", BLACK)],
        ARBOR_Y,
        ARBOR_Z,
    )
    return Compound(
        label="Guards",
        children=[named(upper, "Fixed upper guard", CAST), retracting, named(hinge, "Front pivot arm", CAST)],
    )


def drive_and_handles() -> Compound:
    # Rounded profiles follow the transverse motor and the open grip visible in photos 1, 3 and 4.
    gearbox = shaft(-103, ARBOR_Y, ARBOR_Z, 37, 49)
    motor = box_at(-210, 99, 67, 115, 85, 78, 16)
    cap = box_at(-218, 101, 69, 19, 81, 74, 8)

    for i in range(5):
        vent = box_at(-220, 115 + i * 11, 94, 8, 5, 25, 2)
        cap -= vent
        rib = box_at(-198, 97, 84 + i * 7, 89, 4, 3, 1.4)
        motor = motor.fuse(rib).solid()
    brush_cap = Solid.make_cylinder(9, 4, Plane(origin=(-190, 101, 121), z_dir=(0, -1, 0)))
    brush_cap -= box_at(-195, 96, 120, 10, 2, 2)

    x = -114
    outside = side_outline(
        x, [(49, 112), (45, 191), (64, 220), (164, 244), (206, 253), (223, 246), (248, 142), (229, 118), (171, 110)], 12
    )
    inside = side_outline(x, [(82, 151), (77, 183), (88, 193), (189, 215), (200, 204), (212, 157), (199, 147)], 9)
    handle = Solid.extrude(Face(outside, [inside]), (34, 0, 0))
    handle = handle.fillet(4, handle.faces().filter_by(Plane.YZ).edges())
    trigger = Solid.extrude(
        Face(side_outline(-107, [(168, 211), (197, 220), (204, 201), (195, 193), (180, 195)], 4)), (20, 0, 0)
    )
    post = shaft(-143, 210, 125, 12, 47)
    grip = shaft(-188, 210, 126, 21, 53)
    grip = grip.fillet(5, grip.edges().filter_by(Plane.YZ))
    clamp = shaft(-69, 47, 86, 9, 16)
    depth_lever = Solid.extrude(
        Face(side_outline(-73, [(40, 82), (51, 82), (55, 111), (47, 122), (41, 120)], 3)), (8, 0, 0)
    )

    cord_points: list[VectorLike] = [
        (-96.0, 51.0, 178.0),
        (-97.0, 31.0, 180.0),
        (-108.0, 10.0, 174.0),
        (-125.0, -10.0, 153.0),
        (-137.0, -28.0, 135.0),
    ]
    path = Edge.make_spline(cord_points)
    cable = Solid.sweep(Face(Wire.make_circle(4, Plane(origin=cord_points[0], z_dir=path.tangent_at(0)))), path)
    boot = Solid.make_cone(10, 6, 21, Plane(origin=cord_points[0], z_dir=(-0.05, -1, 0.1)))
    return Compound(
        label="Motor and handles",
        children=[
            named(gearbox, "Gear housing", CAST),
            named(shaft(-55, ARBOR_Y, ARBOR_Z, 10, 16), "Spindle", STEEL_GREY),
            named(shaft(-52, ARBOR_Y, ARBOR_Z, 17, 11.2), "Inner flange", CAST),
            named(motor, "Motor case", YELLOW),
            named(cap, "Vented end cap", BLACK),
            named(brush_cap, "Brush cap", BLACK),
            named(handle, "Main handle", YELLOW),
            named(trigger, "Trigger", BLACK),
            named(post, "Auxiliary handle mount", YELLOW),
            named(grip, "Auxiliary handle", BLACK),
            named(clamp, "Depth clamp", CAST),
            named(depth_lever, "Depth lock lever", BLACK),
            named(boot, "Cord relief", BLACK),
            named(cable, "Cord at handle", BLACK),
        ],
    )


def pivot_group(label: str, parts: list[Solid | Compound], y: float, z: float, angle: float = 0) -> Compound:
    # The renderer rotates each assembly in its local coordinates.
    origin = Location((0, y, z))
    for part in parts:
        part.move(origin.inverse())
    group = Compound(label=label, children=parts)
    group.location = Location((0, y, z), (angle, 0, 0))
    return group


def build_track_saw() -> Compound:
    raised = plunge_angle(0)
    # Keep one tooth at the bottom of the cutting circle for the depth measurement.
    head = pivot_group(PLUNGE_HEAD, [blade(-raised), guards(), drive_and_handles()], PIVOT_Y, PIVOT_Z, raised)
    return Compound(label="DeWalt DWE565-XE", children=[shoe(), head])
