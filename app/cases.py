from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, model_validator

from .accounts.store import COOKIE, connect, current_user, profile
from .config import CASE_DATA, GUEST_ONLY
from .levels.catalog import next_catalog_level
from .levels.models import LEVEL_SLUG, Level, LevelModel, SceneCulprit


Slug = Annotated[str, Field(pattern=LEVEL_SLUG)]
CaseRow = Annotated[list[Slug], Field(min_length=1)]
router = APIRouter(prefix="/api/cases")


class CasePackage(LevelModel):
    id: Slug
    order: int | None = Field(default=None, ge=1)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    map_shape: Literal["grid", "ship", "train", "plane"] = "grid"
    layout: list[CaseRow] = Field(min_length=1)
    sequence: list[Slug] | None = None

    @property
    def scene_ids(self) -> tuple[str, ...]:
        return tuple(self.sequence) if self.sequence else tuple(scene_id for row in self.layout for scene_id in row)

    @model_validator(mode="after")
    def validate_layout(self):
        if any(len(row) != len(self.layout[0]) for row in self.layout):
            raise ValueError("El plano del caso debe ser rectangular.")
        if self.map_shape == "train" and (len(self.layout) != 1 or len(self.layout[0]) != 6):
            raise ValueError("El plano del tren necesita una fila de seis escenas.")
        if self.map_shape == "plane" and (len(self.layout) != 1 or len(self.layout[0]) != 3):
            raise ValueError("El plano del avión necesita una fila de tres escenas.")
        ids = [scene_id for row in self.layout for scene_id in row]
        if len(set(ids)) != len(ids):
            raise ValueError("Cada escena debe aparecer una sola vez en el plano.")
        if self.sequence is not None and (len(self.sequence) != len(ids) or set(self.sequence) != set(ids)):
            raise ValueError("La secuencia debe incluir cada escena del plano una sola vez.")
        return self


@dataclass(frozen=True)
class CaseScene:
    package: CasePackage
    number: int
    next_id: str | None


def load_case_packages(
    levels: dict[str, Level], directory: Path = CASE_DATA,
) -> tuple[list[CasePackage], dict[str, CaseScene]]:
    packages = []
    scenes: dict[str, CaseScene] = {}
    for path in sorted(directory.glob("*.json")):
        package = CasePackage.model_validate_json(path.read_text(encoding="utf-8"))
        if path.stem != package.id:
            raise ValueError(f"El identificador del caso debe coincidir con el archivo {path.name}.")
        ids = package.scene_ids
        if any(scene_id in scenes or scene_id not in levels or not levels[scene_id].is_case_scene for scene_id in ids):
            raise ValueError(f"{package.id}: todas las escenas deben existir y pertenecer a un solo caso.")
        if len({levels[scene_id].size for scene_id in ids}) != 1:
            raise ValueError(f"{package.id}: las escenas deben tener el mismo tamaño para unir sus casillas.")
        for number, scene_id in enumerate(ids, start=1):
            final = number == len(ids)
            if isinstance(levels[scene_id].case_resolution, SceneCulprit) != final:
                raise ValueError(f"{package.id}: solo la última escena debe identificar al culpable.")
            scenes[scene_id] = CaseScene(package, number, None if final else ids[number])
        packages.append(package)
    if missing := {level.id for level in levels.values() if level.is_case_scene} - scenes.keys():
        raise ValueError(f"Escenas sin caso: {', '.join(sorted(missing))}.")
    packages.sort(key=lambda item: (item.order is None, item.order or 0, item.id))
    return packages, scenes


def next_playable_level(level: Level, levels: dict[str, Level], scenes: dict[str, CaseScene]) -> Level | None:
    if scene := scenes.get(level.id):
        return levels.get(scene.next_id) if scene.next_id else None
    return next_catalog_level(level, levels.values())


def completed_case_scenes(request: Request) -> set[str]:
    if not GUEST_ONLY and request.cookies.get(COOKIE):
        with closing(connect()) as db:
            username = current_user(db, request)
            if username:
                return set(profile(db, username)["completed"])
    # Guests keep their progress in the browser. The cookie mirrors it for page and API navigation.
    return set(request.cookies.get("assoku_guest_completed", "").split("."))


def case_scene_available(scene: CaseScene, completed: set[str]) -> bool:
    return all(previous in completed for previous in scene.package.scene_ids[:scene.number - 1])


def require_case_scene(level: Level, request: Request) -> None:
    scene = request.app.state.case_scenes.get(level.id)
    if scene and scene.number > 1 and not case_scene_available(scene, completed_case_scenes(request)):
        raise HTTPException(404, "Ese nivel no está disponible.")


@router.get("")
def list_cases(request: Request):
    levels = request.app.state.levels
    completed = completed_case_scenes(request)
    packages = []
    for package in request.app.state.case_packages:
        slots = {scene_id: row * len(items) + column
                 for row, items in enumerate(package.layout) for column, scene_id in enumerate(items)}
        scenes = []
        for scene_id in package.scene_ids:
            level = levels[scene_id]
            scenes.append({
                "id": level.id,
                "title": level.title,
                "url": level.url,
                "size": level.size,
                "solved": scene_id in completed,
                "room_map": level.room_map,
                "tiles": level.tiles,
                "room_colors": {room.id: room.color for room in level.rooms},
            })
            if scene_id not in completed:
                break
        packages.append({
            "id": package.id,
            "title": package.title,
            "description": package.description,
            "map": {
                "shape": package.map_shape,
                "columns": len(package.layout[0]),
                "rows": len(package.layout),
                "slots": [slots[scene_id] for scene_id in package.scene_ids],
            },
            "scenes": scenes,
        })
    return packages
