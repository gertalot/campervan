"""Capture and replay the installed OCP viewer protocol."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any, Literal

import orjson

from campervan.cad.stock import material_for
from campervan.model_cache import ModelBundle
from campervan.parameters import Parameters
from campervan.settings import Settings

if TYPE_CHECKING:
    from build123d import Compound

    from campervan.materials import StockFace


def build_viewer_frames(
    model: Compound, parameters: Parameters | None = None,
) -> list[tuple[Literal["B", "D", "S"], str]]:
    """Use OCP's transport interface to capture a complete show, without a viewer connection."""
    from ocp_viewer_core.codec import default  # type: ignore[import-untyped]
    from ocp_viewer_core.comms import Comms, Session  # type: ignore[import-untyped]
    from ocp_viewer_core.config import Camera, Config  # type: ignore[import-untyped]
    from ocp_viewer_core.show import Viewer  # type: ignore[import-untyped]

    class BundleComms(Comms[None]):  # type: ignore[misc]
        def __init__(self) -> None:
            super().__init__()
            self.frames: list[tuple[Literal["B", "D", "S"], str]] = []

        def capture(self, kind: Literal["B", "D", "S"], data: Any) -> None:
            self.frames.append((kind, orjson.dumps(data, default=default, option=orjson.OPT_SERIALIZE_NUMPY).decode()))

        def send_data(self, data: Any, timeit: bool = False) -> None:
            self.capture("D", data)

        def send_backend(self, data: Any, timeit: bool = False) -> None:
            self.capture("B", data)

        def send_config(self, config: Any, timeit: bool = False) -> None:
            self.capture("S", config)

        def status(self) -> dict[str, Any]:
            return {}

        def workspace_config(self) -> dict[str, Any]:
            return {"_splash": False}

        def send_command(self, data: Any, timeit: bool = False) -> Any:
            raise ValueError(f"Unexpected viewer command while saving a model: {data}")

    transport = BundleComms()
    viewer = Viewer(Config(Session(transport), exclude_keys=()))
    viewer.show(model, reset_camera=Camera.KEEP, theme="dark", grid=False, tools=False, glass=False)
    if parameters is not None:
        transport.send_data(motion_data(parameters))
    return transport.frames


def display_frame(payload: str, appearance: dict[str, StockFace]) -> dict[str, Any]:
    """Apply selected stock appearances to the live and exported CAD scenes."""
    message: dict[str, Any] = orjson.loads(payload)
    if message.get("type") == "data":
        textures: dict[str, str] = {}
        nodes = [message["data"]["shapes"]]
        while nodes:
            node = nodes.pop()
            if "parts" in node:
                nodes.extend(node["parts"])
            elif node.get("type") == "shapes":
                role = material_for(tuple(node["id"].strip("/").split("/")))
                if face := appearance.get(role):
                    node["color"] = face.colour
                    if face.texture:
                        textures[node["id"]] = face.texture
        message["stockTextures"] = textures
    return message


def replay_model(bundle: ModelBundle, settings: Settings, appearance: dict[str, StockFace]) -> None:
    """Deliver the saved messages in order, using the existing OCP socket and measurement backend."""
    from websockets.sync.client import connect

    with connect(f"ws://{settings.viewer_host}:{settings.viewer_port}") as socket:
        # Load exact measurement shapes before displaying their matching mesh.
        for kind, payload in sorted(bundle.frames, key=lambda frame: frame[0] != "B"):
            if kind == "D":
                payload = orjson.dumps(display_frame(payload, appearance)).decode()
            socket.send(f"{kind}:{payload}")
            if kind == "B" and not json.loads(socket.recv()).get("ok"):
                raise RuntimeError("CAD viewer did not accept the saved measurement geometry")


def motion_data(parameters: Parameters) -> dict[str, Any]:
    from campervan.cad.bed_motion import bed_keyframes
    from campervan.cad.body import rear_hatch_angle, sliding_door_offset
    from campervan.cad.cabinet_doors import cabinet_door_motions
    from campervan.cad.cushions import cushion_motion_tracks, lid_cushion_tracks
    from campervan.cad.gear import gear_motions
    from campervan.cad.table import table_motions
    from campervan.cad.mirror import mirror_motion_tracks
    from campervan.cad.sliding_bed import long_bed_layout
    from campervan.cad.bed_lift import lift_motion_tracks

    door_tracks: list[dict[str, Any]] = [
        {
            "path": f"/Campervan/Vehicle references/Sliding doors/{side.title()} door",
            "axis": axis,
            "keyframes": [
                (percent, sliding_door_offset(parameters, percent, side == "right")[index]) for percent in (0, 85, 100)
            ],
        }
        for side in ("left", "right")
        for index, axis in enumerate(("x", "y"))
    ]
    door_tracks.append(
        {
            "path": "/Campervan/Vehicle references/Rear opening/Rear hatch",
            "axis": "x",
            "kind": "rotation",
            "keyframes": [(percent, rear_hatch_angle(percent)) for percent in (0, 100)],
        }
    )
    # The host applies independent translations and hinge rotations relative to the published CAD pose.
    return {
        "type": "campervan_motion",
        "motions": {
            **gear_motions(parameters),
            **table_motions(parameters),
            **cabinet_door_motions(parameters),
            "doors_close_percent": {
                "position": parameters.doors_close_percent,
                "tracks": door_tracks,
            },
            "bed_extension_percent": {
                "position": parameters.bed_extension_percent,
                "tracks": mirror_motion_tracks(
                    [
                        {
                            "path": "/Campervan/Long bench/Hinged lid/Sliding bed/Sliding assembly",
                            "axis": "x",
                            "keyframes": bed_keyframes(long_bed_layout(parameters).travel),
                        },
                        *cushion_motion_tracks(parameters, "bed_extension_percent"),
                    ]
                ),
            },
            "bed_lid_open_percent": {
                "position": parameters.bed_lid_open_percent,
                "tracks": mirror_motion_tracks(
                    [*lift_motion_tracks(long_bed_layout(parameters).lid_rear, long_bed_layout(parameters).box_top),
                     *lid_cushion_tracks(parameters)]
                ),
            },
        },
    }
