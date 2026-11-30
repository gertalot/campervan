"""CAD models for workshop jigs."""

import json
from dataclasses import dataclass
from functools import cache


@dataclass(frozen=True)
class TrackSpec:
    title: str
    board_lengths: tuple[float, ...]
    t_square: bool
    lower_bar_lengths: tuple[int, ...]

    @property
    def length(self) -> int:
        return sum(self.lower_bar_lengths)

    def __post_init__(self) -> None:
        if sum(self.board_lengths) != self.length:
            raise ValueError("The laminate and aluminium must cover the same track length.")


@dataclass(frozen=True)
class ParallelGuideSpec:
    title: str = "Parallel Guide"
    cross_rail_length: float = 827.0


JigSpec = TrackSpec | ParallelGuideSpec

TRACK_SAWS: dict[str, JigSpec] = {
    "t-square-track": TrackSpec("T-Square Track", (500,), True, (500,)),
    "track-saw": TrackSpec("Track Saw", (610, 610), False, (1220,)),
    "track-saw-2500": TrackSpec("Track Saw", (642.5, 1215, 642.5), False, (500, 2000)),
    "parallel-guide": ParallelGuideSpec(),
}


@cache
def track_saw_scene(track: JigSpec) -> bytes:
    """Return the saw display frames for both the local page and the static export."""
    from campervan.jigs.track_sled import build_track_assembly, sled_motions
    from campervan.viewer import build_viewer_frames

    frames = build_viewer_frames(build_track_assembly(track))
    frames.append(("D", json.dumps({"type": "campervan_motion", "motions": sled_motions(track)})))
    return ("[" + ",".join(payload for kind, payload in frames if kind != "B") + "]").encode()
