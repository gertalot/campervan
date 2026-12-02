"""Versioned parameter and model routes, with lifespan-owned regeneration."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from importlib.util import find_spec
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Body, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from campervan.apriltags import AprilTagSettings, generate_pdf
from campervan.coordinator import Coordinator, ModelStatus, Regenerate
from campervan.cross_sections import register_cross_sections
from campervan.cutting import stock_groups
from campervan.cutting_models import CuttingSettings, LayoutRequest, StockUpdate
from campervan.inspiration import register_inspiration
from campervan.jigs import JIG_SLUGS, jig_scene
from campervan.mannequins import MannequinSettings
from campervan.materials import ROLES, MaterialUpdate, resolve
from campervan.paint import PaintChange, PaintSwatch, PaintView
from campervan.parameter_fit import FitError, fit_parameters
from campervan.parameters import Parameters
from campervan.paths import PROJECT_PATH
from campervan.planning_api import register_planning
from campervan.scan_layouts import ScanLayouts
from campervan.scan_library import ScanLibraryStore, decorate_scans
from campervan.scan_library_api import register_scan_library
from campervan.scan_measurements_api import register_scan_measurements
from campervan.scan_processing import ScanProcessing
from campervan.scan_processing_api import register_scan_processing
from campervan.scans import completed_scans, scan_asset
from campervan.settings import Settings, load_settings
from campervan.snapshot import ParameterResponse, cutting_data, material_data, parameter_response
from campervan.worker import model_updates


class BuildOptions(BaseModel):
    table_included: float = Field(default=1, ge=0, le=1, multiple_of=1, allow_inf_nan=False)


class Positions(BaseModel):
    """Live pose controls, updated without regenerating geometry."""

    table_mount: float = Field(default=0, ge=0, le=2, multiple_of=2, allow_inf_nan=False)
    table_height_mm: float = Field(default=700, ge=620, le=780, allow_inf_nan=False)
    table_arm_swivel_deg: float = Field(default=180, ge=0, le=360, allow_inf_nan=False)
    table_top_rotation_deg: float = Field(default=0, ge=0, le=360, allow_inf_nan=False)
    table_top_offset_percent: float = Field(default=0, ge=-100, le=100, allow_inf_nan=False)
    table_fold_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    table_stowed_x_mm: float = Field(default=800, ge=-1000, le=2500, allow_inf_nan=False)
    table_stowed_y_mm: float = Field(default=450, ge=-1000, le=2500, allow_inf_nan=False)
    table_stowed_z_mm: float = Field(default=0, ge=0, le=1500, allow_inf_nan=False)
    table_stowed_yaw_deg: float = Field(default=0, ge=0, le=360, allow_inf_nan=False)

    bed_extension_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    bed_lid_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    doors_close_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_rear_upper_1_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_rear_upper_2_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_cab_end_upper_1_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_cab_end_upper_2_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_lower_doors_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_front_middle_door_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    cabinet_front_upper_door_open_percent: float = Field(default=0, ge=0, le=100, allow_inf_nan=False)
    solar_bag_x_mm: float = 750
    solar_bag_y_mm: float = 45
    solar_bag_z_mm: float = 0
    solar_bag_yaw_deg: float = 0
    chair_1_x_mm: float = 520
    chair_1_y_mm: float = 600
    chair_1_z_mm: float = 0
    chair_1_yaw_deg: float = 90
    chair_2_x_mm: float = 640
    chair_2_y_mm: float = 600
    chair_2_z_mm: float = 0
    chair_2_yaw_deg: float = 90
    chilly_bin_x_mm: float = 750
    chilly_bin_y_mm: float = 1050
    chilly_bin_z_mm: float = 0
    chilly_bin_yaw_deg: float = 90
    chilly_bin_handle_angle_deg: float = 0


def build_app(
    settings: Settings, regenerator: Regenerate = model_updates, project_path: Path = PROJECT_PATH
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        coordinator = Coordinator(settings, regenerator, project_path)
        app.state.coordinator = coordinator
        await coordinator.ensure_cutting()
        stop = asyncio.Event()
        watcher = None
        if settings.development:
            from campervan.dev import watch_cad

            watcher = asyncio.create_task(watch_cad(Path(__file__).resolve().parent / "cad", coordinator, stop))
        try:
            yield
        finally:
            try:
                if watcher is not None:
                    stop.set()
                    watcher.cancel()
                    try:
                        await watcher
                    except asyncio.CancelledError:
                        pass
            finally:
                await scan_processing.close()
                await coordinator.close()

    app = FastAPI(lifespan=lifespan)
    scan_library = ScanLibraryStore(project_path.with_name("scan-library.json"))
    scan_layouts = ScanLayouts(project_path.with_name("scan-measurements.json"))
    scan_processing = ScanProcessing(scan_library, scan_layouts)
    register_scan_measurements(app, scan_layouts)
    read_scan_library = register_scan_library(app, scan_library, scan_processing)
    register_scan_processing(app, scan_processing, scan_layouts)
    register_planning(app, project_path)
    register_cross_sections(app, project_path)
    register_inspiration(app, project_path.parent / "inspiration")
    package = find_spec("ocp_viewer")
    assert package is not None and package.origin is not None
    assets = Path(package.origin).parent / "server" / "static"

    @app.get("/viewer-assets/js/shared-renderer.js", include_in_schema=False)
    async def shared_renderer() -> Response:
        # The pinned OCP bundle includes the complete THREE namespace. Expose it
        # from this same module so app meshes and GLTFLoader share its constructors.
        source = (assets / "js" / "three-cad-viewer.esm.js").read_text()
        return Response(source + "\nexport { THREE as sharedThree };\n", media_type="text/javascript")

    app.mount("/viewer-assets", StaticFiles(directory=assets), name="viewer-assets")

    @app.get("/api/v1/jigs/{jig}")
    def get_jig(jig: str) -> Response:
        if jig not in JIG_SLUGS:
            raise HTTPException(status_code=404, detail="Unknown jig")
        return Response(jig_scene(jig), media_type="application/json")

    @app.get("/api/v1/scans")
    def scans() -> list[dict[str, Any]]:
        directory = project_path.parent.resolve()
        discovered = [
            {"name": path.name, "bytes": path.stat().st_size}
            for path in sorted(directory.glob("*.ply"))
            if path.is_file() and path.resolve().parent == directory
        ] + completed_scans()
        return decorate_scans(discovered, read_scan_library())

    @app.get("/api/v1/scans/runs/{run_id}/assets/{asset_name:path}")
    def generated_scan_asset(run_id: str, asset_name: str) -> FileResponse:
        try:
            path = scan_asset(run_id, asset_name)
        except (ValueError, OSError, KeyError, TypeError) as error:
            raise HTTPException(status_code=404, detail="Scan asset not found.") from error
        return FileResponse(path)

    @app.get("/api/v1/scans/{filename}")
    def scan_cloud(filename: str) -> FileResponse:
        directory = project_path.parent.resolve()
        path = (directory / filename).resolve()
        if path.parent != directory or path.suffix != ".ply" or not path.is_file():
            raise HTTPException(status_code=404, detail="Scan point cloud not found.")
        return FileResponse(path, media_type="application/octet-stream")

    def get_coordinator(request: Request) -> Coordinator:
        coordinator: Coordinator = request.app.state.coordinator
        return coordinator

    CurrentCoordinator = Annotated[Coordinator, Depends(get_coordinator)]

    @app.exception_handler(ValueError)
    async def value_error(request: Request, error: ValueError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(error)})

    @app.get("/api/v1/parameters", response_model=ParameterResponse)
    async def get_parameters(coordinator: CurrentCoordinator) -> ParameterResponse:
        return parameter_response(
            coordinator.session_id,
            coordinator.parameters,
            settings.viewer_url,
            coordinator.mannequins,
        )

    @app.post("/api/v1/apriltags/layout")
    def apriltag_layout(settings: AprilTagSettings) -> dict[str, int | float]:
        return settings.layout()

    @app.post("/api/v1/apriltags/pdf")
    def apriltag_pdf(settings: AprilTagSettings) -> Response:
        last_id = settings.start_id + settings.count - 1
        filename = f"apriltags-36h11-{settings.start_id}-{last_id}.pdf"
        return Response(
            generate_pdf(settings),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    @app.post("/api/v1/parameters/preview", response_model=ParameterResponse)
    async def preview_parameters(parameters: Parameters, coordinator: CurrentCoordinator) -> ParameterResponse:
        parameters = resolve(parameters, coordinator.materials)
        adjustments: dict[str, str] = {}
        errors: dict[str, str] = {}
        try:
            parameters, adjustments = fit_parameters(parameters)
        except FitError as error:
            errors[error.field] = str(error)
        response = parameter_response(coordinator.session_id, parameters, settings.viewer_url, coordinator.mannequins)
        return response.model_copy(update={"errors": errors, "adjustments": adjustments})

    @app.put("/api/v1/parameters", status_code=202, response_model=ModelStatus)
    async def put_parameters(parameters: Parameters, coordinator: CurrentCoordinator) -> ModelStatus:
        await coordinator.accept(parameters)
        return coordinator.status()

    @app.get("/api/v1/materials")
    async def get_materials(coordinator: CurrentCoordinator) -> dict[str, object]:
        status = coordinator.status()
        return material_data(
            coordinator.parameters,
            coordinator.materials,
            coordinator.cuts,
            coordinator.cuts_revision,
            status.requested_revision,
        )

    @app.get("/api/v1/paint")
    async def get_paint(coordinator: CurrentCoordinator) -> PaintView:
        return coordinator.paint.view()

    @app.put("/api/v1/paint/assignment")
    async def set_paint_assignment(change: PaintChange, coordinator: CurrentCoordinator) -> PaintView:
        coordinator.set_paint(coordinator.paint.assign(change))
        return coordinator.paint.view()

    @app.post("/api/v1/paint/history/{direction}")
    async def step_paint_history(direction: Literal["undo", "redo"], coordinator: CurrentCoordinator) -> PaintView:
        coordinator.set_paint(coordinator.paint.step(direction))
        return coordinator.paint.view()

    @app.put("/api/v1/paint/favourites")
    async def set_paint_favourites(
        favourites: Annotated[list[PaintSwatch], Body(embed=True)],
        coordinator: CurrentCoordinator,
    ) -> None:
        coordinator.set_paint(coordinator.paint.model_copy(update={"favourites": favourites}))

    @app.patch("/api/v1/build-options", response_model=BuildOptions)
    async def set_build_options(options: BuildOptions, coordinator: CurrentCoordinator) -> BuildOptions:
        await coordinator.set_build_options(options.model_dump(exclude_unset=True))
        return BuildOptions.model_validate(coordinator.parameters.model_dump())

    def current_cutting_data(coordinator: Coordinator) -> dict[str, Any]:
        return cutting_data(
            coordinator.cuts,
            coordinator.materials,
            coordinator.cutting,
            coordinator.cutting_jobs,
            coordinator.cuts_revision == coordinator.status().requested_revision,
        )

    @app.get("/api/v1/cutting")
    async def get_cutting(coordinator: CurrentCoordinator) -> dict[str, Any]:
        return current_cutting_data(coordinator)

    def cutting_group(key: str, coordinator: Coordinator) -> dict[str, Any]:
        group = next((g for g in stock_groups(coordinator.cuts, coordinator.materials, coordinator.cutting)
                      if g["key"] == key), None)
        if group is None:
            raise HTTPException(422, "This material is no longer in the cut list.")
        return group

    @app.put("/api/v1/cutting/settings")
    async def put_cutting_settings(settings: CuttingSettings, coordinator: CurrentCoordinator) -> dict[str, Any]:
        await coordinator.stop_cutting()
        coordinator.cutting.settings = settings
        coordinator.save_cutting()
        coordinator.cutting_changed()
        await coordinator.ensure_cutting()
        return current_cutting_data(coordinator)

    @app.put("/api/v1/cutting/options")
    async def put_cutting_options(update: StockUpdate, coordinator: CurrentCoordinator) -> dict[str, Any]:
        cutting_group(update.group, coordinator)
        await coordinator.stop_cutting(update.group)
        coordinator.cutting.options[update.group] = update.options
        coordinator.save_cutting()
        coordinator.cutting_changed()
        await coordinator.ensure_cutting()
        return current_cutting_data(coordinator)

    @app.post("/api/v1/cutting/layout", status_code=202)
    async def generate_cutting_layout(update: LayoutRequest, coordinator: CurrentCoordinator) -> dict[str, Any]:
        if coordinator.cuts_revision != coordinator.status().requested_revision:
            raise HTTPException(409, "The cut list is waiting for the current CAD model. Generate after it finishes.")
        group = cutting_group(update.group, coordinator)
        await coordinator.start_cutting(group)
        return current_cutting_data(coordinator)

    @app.post("/api/v1/cutting/stop")
    async def stop_cutting_layout(update: LayoutRequest, coordinator: CurrentCoordinator) -> dict[str, Any]:
        coordinator.pause_cutting(update.group)
        return current_cutting_data(coordinator)

    @app.put("/api/v1/materials", status_code=202, response_model=ModelStatus)
    async def put_materials(update: MaterialUpdate, coordinator: CurrentCoordinator) -> ModelStatus:
        role = next((role for role in ROLES if role.id == update.role), None)
        if role is None:
            raise HTTPException(422, "Unknown material role")
        if set(update.custom) - role.fields.keys() or (update.custom and update.selection.product_id):
            raise HTTPException(422, "Custom dimensions require custom stock and must match this material role")
        values = coordinator.parameters.model_dump()
        values.update({role.fields[key]: value for key, value in update.custom.items()})
        parameters = Parameters.model_validate(values)
        await coordinator.accept(parameters, coordinator.materials | {role.id: update.selection})
        return coordinator.status()

    @app.post("/api/v1/model/load", response_model=ModelStatus)
    async def load_model(coordinator: CurrentCoordinator) -> ModelStatus:
        return await coordinator.load()

    @app.post("/api/v1/model/regenerate", status_code=202, response_model=ModelStatus)
    async def regenerate(coordinator: CurrentCoordinator) -> ModelStatus:
        await coordinator.accept(force=True)
        return coordinator.status()

    @app.patch("/api/v1/model/position", response_model=Positions)
    async def set_position(position: Positions, coordinator: CurrentCoordinator) -> Positions:
        coordinator.set_positions(position.model_dump(exclude_unset=True))
        return Positions.model_validate(coordinator.parameters.model_dump())

    @app.put("/api/v1/model/mannequins", response_model=MannequinSettings)
    async def set_mannequins(settings: MannequinSettings, coordinator: CurrentCoordinator) -> MannequinSettings:
        return coordinator.set_mannequins(settings)

    @app.get("/api/v1/model/status", response_model=ModelStatus)
    async def model_status(coordinator: CurrentCoordinator) -> ModelStatus:
        return coordinator.status()

    return app


def create_app() -> FastAPI:
    settings = load_settings()
    app = build_app(settings)
    if not settings.development:
        web = Path(__file__).resolve().parent / "web"
        if not (web / "index.html").is_file():
            raise RuntimeError("Built frontend missing. Run make build first, or use make dev-api for development.")

        @app.get("/cad", include_in_schema=False)
        @app.get("/plan", include_in_schema=False)
        @app.get("/cuts", include_in_schema=False)
        @app.get("/fabric", include_in_schema=False)
        @app.get("/jigs/bench", include_in_schema=False)
        @app.get("/jigs/track-saw", include_in_schema=False)
        @app.get("/jigs/t-square-track", include_in_schema=False)
        @app.get("/jigs/parallel-guide", include_in_schema=False)
        @app.get("/inspiration", include_in_schema=False)
        @app.get("/floor-pattern", include_in_schema=False)
        @app.get("/apriltags", include_in_schema=False)
        @app.get("/scan", include_in_schema=False)
        @app.get("/bom", include_in_schema=False)
        @app.get("/bom/{material}", include_in_schema=False)
        async def frontend_view() -> FileResponse:
            return FileResponse(web / "index.html")

        app.mount("/", StaticFiles(directory=web, html=True), name="frontend")
    return app
