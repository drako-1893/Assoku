import re
from contextlib import closing
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ..accounts.store import COOKIE, connect, current_user, profile, save_progress
from ..cases import next_playable_level, require_case_scene
from ..config import GUEST_ONLY
from .catalog import is_catalog_visible
from .models import BOARD_SIZES, LEVEL_SLUG, MISSING_CELL, Level, LevelSummary, PlayableLevel, RoomId, SceneCulprit, SceneLead
from .walkthrough import SolutionStep


router = APIRouter(prefix="/api/levels")


class Attempt(BaseModel):
    positions: dict[RoomId, int] = Field(max_length=max(BOARD_SIZES.values()))


class OpeningHint(BaseModel):
    person: RoomId
    deduction: str


@router.get("")
def list_levels(
    request: Request,
    type: Annotated[str | None, Query(pattern=LEVEL_SLUG)] = None,
) -> list[LevelSummary]:
    return [
        LevelSummary(**level.model_dump(include=set(LevelSummary.model_fields)))
        for level in request.app.state.levels.values()
        if is_catalog_visible(level) and (type is None or level.type == type)
    ]


def find_level(level_id: str, request: Request) -> Level:
    level = request.app.state.levels.get(level_id) or request.app.state.levels_by_number.get(level_id)
    if level is None:
        raise HTTPException(404, "Ese nivel no existe.")
    require_case_scene(level, request)
    return level


@router.get("/{level_id}", response_model=PlayableLevel)
def get_level(level_id: str, request: Request) -> Level:
    return find_level(level_id, request)


@router.get("/{level_id}/walkthrough")
def get_walkthrough(level_id: str, request: Request) -> list[SolutionStep]:
    level = find_level(level_id, request)
    return request.app.state.walkthroughs[level.id]


@router.get("/{level_id}/hint")
def get_opening_hint(level_id: str, request: Request) -> OpeningHint:
    level = find_level(level_id, request)
    steps = request.app.state.walkthroughs[level.id]
    step = next((step for step in steps if step.person), steps[0])
    names = {person.initial: person.name for person in level.participants}
    person = step.person or next(person.initial for person in level.participants if person.clues)
    deduction = re.sub(r"\[\[([A-Z])\]\]", lambda reference: names[reference[1]], step.text)
    return OpeningHint(person=person, deduction=deduction)


@router.post("/{level_id}/check")
def check_level(level_id: str, attempt: Attempt, request: Request):
    level = find_level(level_id, request)
    if (attempt.positions.keys() != level.solution.keys()
            or any(not 0 <= index < level.size ** 2 for index in attempt.positions.values())):
        raise HTTPException(422, "Coloca todas las fichas antes de comprobar el tablero.")
    if any(level.tiles[index // level.size][index % level.size] == MISSING_CELL
           for index in attempt.positions.values()):
        raise HTTPException(422, "Cada ficha debe ocupar una casilla del tablero.")
    misplaced = [
        person.initial for person in level.participants
        if attempt.positions[person.initial] != level.solution[person.initial]
    ]
    result = {"misplaced": misplaced, "culprit": None}
    if not misplaced:
        resolution = level.case_resolution
        if isinstance(resolution, SceneLead):
            result["lead"] = resolution.text
        elif isinstance(resolution, SceneCulprit):
            result["culprit"] = level.scene_culprit(resolution)
        else:
            result["culprit"] = level.victim_companions()[0].initial
        if resolution and resolution.evidence:
            result["evidence"] = resolution.evidence
        next_level = next_playable_level(level, request.app.state.levels, request.app.state.case_scenes)
        result["next_level"] = (
            {"order": next_level.order, "title": next_level.title, "url": next_level.url} if next_level else None
        )
    if not GUEST_ONLY and not misplaced and request.cookies.get(COOKIE):
        with closing(connect()) as db, db:
            username = current_user(db, request)
            if username:
                save_progress(db, username, [level.id], request.app.state.levels)
                result["progress"] = profile(db, username)
    return result
