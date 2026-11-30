"""Plywood rip fence under the two downward-facing slots of the parallel guide."""

from build123d import Color, Compound, Face, Location, Plane, Solid

from campervan.jigs.track_saw import BLACK, STEEL_GREY, box_at, named, outline

RIP_FENCE = "Rip fence"
PLY = Color(0.82, 0.67, 0.45)
THICKNESS, LEG_WIDTH, HEAD_LENGTH, FACE_HEIGHT = 18.0, 50.0, 140.0, 50.0
INITIAL_WIDTH = 100.0
BOLT_RADIUS = 25.4 * (5 / 16) / 2


def track_clamp() -> Compound:
    """Local origin is the top of the plate. Hardware envelopes are nominal."""
    lip = 2.0
    head = box_at(-9, -6, lip, 18, 12, 2.5)
    shank = Solid.make_cylinder(BOLT_RADIUS, 38, Plane(origin=(0, 0, lip - 38)))
    bolt = head.fuse(shank)
    washer_z = -THICKNESS - 1.5
    washer = Solid.make_cylinder(9, 1.5, Plane(origin=(0, 0, washer_z)))
    knob_z = washer_z - 16
    boss = Solid.make_cylinder(8, 16, Plane(origin=(0, 0, knob_z)))
    grip = Solid.make_cylinder(12, 9, Plane(origin=(0, 0, knob_z)))
    for x, y in [(10.5, 0), (0, 10.5), (-10.5, 0), (0, -10.5)]:
        grip = grip.fuse(Solid.make_cylinder(7, 9, Plane(origin=(x, y, knob_z))))
    bore = Solid.make_cylinder(BOLT_RADIUS, 18, Plane(origin=(0, 0, knob_z)))
    return Compound(children=[
        named(bolt, '5⁄16″ × 38 mm T-bolt', STEEL_GREY),
        named(washer - bore, "Washer", STEEL_GREY),
        named(boss.fuse(grip) - bore, "Threaded knob", BLACK),
    ])


def rip_fence(rear_slot: float, front_slot: float, face_x: float, top: float) -> Compound:
    """The local X=0 plane is the face that touches the workpiece."""
    half = LEG_WIDTH / 2
    rear, front = rear_slot - half, front_slot + half
    border = [(0, rear), (HEAD_LENGTH, rear), (HEAD_LENGTH, rear + LEG_WIDTH),
              (2 * LEG_WIDTH, rear + LEG_WIDTH), (LEG_WIDTH, rear + 2 * LEG_WIDTH),
              (LEG_WIDTH, front), (0, front)]
    wire = outline([(x + THICKNESS, y, -THICKNESS) for x, y in border])
    plate = Solid.extrude(Face(wire), (0, 0, THICKNESS))
    face = box_at(0, rear, -FACE_HEIGHT, THICKNESS, front - rear, FACE_HEIGHT)
    screws = []
    for i in range(4):
        y = rear_slot + i * (front_slot - rear_slot) / 3
        axis = Plane(origin=(0, y, -THICKNESS / 2), z_dir=(1, 0, 0))
        head = Solid.make_cone(4, 2, 2, axis)
        screw = head.fuse(Solid.make_cylinder(2, 35, axis))
        face -= screw
        plate -= screw
        drive = box_at(0, y - 2.5, -THICKNESS / 2 - 0.5, 1.2, 5, 1)
        screws.append(named(screw - drive, f"Flush screw {i + 1}", STEEL_GREY))

    clamps = []
    for label, x, y in [("Rear inner clamp", half, rear_slot), ("Rear outer clamp", HEAD_LENGTH - half, rear_slot),
                        ("Front clamp", half, front_slot)]:
        cx = THICKNESS + x
        plate -= Solid.make_cylinder(4.25, THICKNESS, Plane(origin=(cx, y, -THICKNESS)))
        clamp = track_clamp()
        clamp.label, clamp.location = label, Location((cx, y, 0))
        clamps.append(clamp)
    fence = Compound(label=RIP_FENCE, children=[
        named(plate, "One-piece plywood L", PLY), named(face, "Hanging plywood face", PLY),
        Compound(label="Face screws", children=screws), *clamps,
    ])
    fence.location = Location((face_x, 0, top))
    return fence
