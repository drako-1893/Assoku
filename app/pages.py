from contextlib import closing
from functools import cache
from html import escape
from json import dumps
from string import Template
from xml.etree import ElementTree

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from .accounts.store import ADMIN_ROLE, account_role, connect, current_user
from .cases import case_scene_available, completed_case_scenes, next_playable_level
from .config import APP_VERSION, DEV_MODE, GUEST_ONLY, STATIC_PREFIX, WEB
from .levels.catalog import is_catalog_visible
from .levels.models import PORTRAIT_HELMETS, PORTRAIT_OUTFITS


router = APIRouter(include_in_schema=False)
TEMPLATES = WEB / "templates"
SESSION = {
    "session_controls": "shared/session_controls",
    "session_dialogs": "shared/session_dialogs",
}
CATALOG = {**SESSION, "catalog_nav": "shared/catalog_nav"}


@cache
def portrait_sprite() -> str:
    layers = []
    for path in sorted((WEB / "resources" / "personajes").glob("*.svg")):
        layer = ElementTree.fromstring(path.read_bytes())
        for element in layer.iter():
            element.tag = element.tag.rsplit("}", 1)[-1]
        artwork = "".join(ElementTree.tostring(element, encoding="unicode")
                          for element in layer if element.tag != "title")
        layers.append(f'<g id="portrait-{escape(path.stem)}">{artwork}</g>')
    return '<svg class="tool-symbols" aria-hidden="true"><defs>' + "".join(layers) + '</defs></svg>'


@cache
def portrait_equipment_data() -> str:
    directory = WEB / "resources" / "personajes"
    equipment = {}
    for kind, variants in (("outfit", PORTRAIT_OUTFITS), ("helmet", PORTRAIT_HELMETS)):
        equipment[kind] = []
        for variant in sorted(variants):
            artwork = ElementTree.parse(directory / f"{kind}-{variant}.svg")
            equipment[kind].append({"id": variant, "name": artwork.findtext("{*}title") or variant})
    return escape(dumps(equipment, ensure_ascii=False))


def render_page(
    page, title, description, *, components=None, body_class="", styles=(), level_id="", next_level_url="",
    portrait_equipment="", case_sequence="", game_back_url="/levels", game_back_label="Niveles",
) -> HTMLResponse:
    # Template values come from these routes and local fragments, never from a request.
    fragments = {
        slot: (TEMPLATES / "components" / f"{name}.html").read_text(encoding="utf-8").rstrip()
        for slot, name in (components or {}).items()
    }
    if "catalog_nav" in fragments:
        fragments["catalog_nav"] = Template(fragments["catalog_nav"]).substitute(
            levels_current=' aria-current="page"' if page == "levels" else "",
            cases_current=' aria-current="page"' if page == "cases" else "",
        )
    if page == "game":
        fragments.setdefault("developer_panel", "")
    view = Template((TEMPLATES / "pages" / f"{page}.html").read_text(encoding="utf-8"))
    layout = Template((TEMPLATES / "layout.html").read_text(encoding="utf-8"))
    body = view.substitute(
        fragments, app_version=APP_VERSION, level_id=escape(level_id), next_level_url=escape(next_level_url),
        portrait_equipment=portrait_equipment, case_sequence=escape(case_sequence),
        game_back_url=escape(game_back_url), game_back_label=escape(game_back_label),
    ).rstrip()
    if page == "game":
        body += "\n" + portrait_sprite()
    return HTMLResponse(layout.substitute(
        page=page,
        title=escape(title),
        description=escape(description),
        body_class=escape(body_class),
        guest_only=" data-guest-only" if GUEST_ONLY else "",
        static_prefix=STATIC_PREFIX,
        page_styles="\n  ".join(
            f'<link rel="stylesheet" href="{STATIC_PREFIX}/css/{name}.css">' for name in styles
        ),
        body=body,
    ), headers={"Cache-Control": "no-cache"})


@router.get("/")
@router.get("/niveles.html")
def home():
    return RedirectResponse("/levels")


@router.get("/levels", response_class=HTMLResponse)
def levels_page():
    return render_page(
        "levels", "Niveles", "Selecciona un caso de deducción en Assoku.",
        components={**CATALOG, "card": "levels/card"},
        body_class="levels-page",
        styles=("levels",),
    )


@router.get("/cases", response_class=HTMLResponse)
def cases_page():
    return render_page(
        "cases", "Casos", "Explora investigaciones que conectan varios tableros de Assoku.",
        components=CATALOG,
        body_class="cases-page",
        styles=("cases",),
    )


@router.get("/index.html")
def legacy_game_page(request: Request, nivel: str | None = None):
    levels = request.app.state.levels
    level = levels.get(nivel) if nivel is not None else next(
        (case for case in levels.values() if is_catalog_visible(case)), None
    )
    if nivel is None and level is None:
        return RedirectResponse("/levels")
    if level is None:
        raise HTTPException(404, "Ese nivel no existe.")
    return RedirectResponse(f"/level/{level.order}/")


@router.get("/level/{number:int}/", response_class=HTMLResponse)
def game_page(number: int, request: Request):
    level = request.app.state.levels_by_number.get(str(number))
    if level is None:
        raise HTTPException(404, "Ese nivel no existe.")
    return render_game_page(level, request)


@router.get("/level/{level_id}/", response_class=HTMLResponse)
def permanent_game_page(level_id: str, request: Request):
    level = request.app.state.levels.get(level_id)
    if level is None:
        raise HTTPException(404, "Ese nivel no existe.")
    return render_game_page(level, request)


def render_game_page(level, request: Request):
    scenes = request.app.state.case_scenes
    scene = scenes.get(level.id)
    next_level = next_playable_level(level, request.app.state.levels, scenes)
    navigation = {"game_back_url": "/levels#chess-package"} if level.theme == "chess" else {}
    if scene:
        package = scene.package
        completed = completed_case_scenes(request)
        if not case_scene_available(scene, completed):
            return RedirectResponse(f"/cases#{package.id}", headers={"Cache-Control": "no-store"})
        if next_level and not case_scene_available(scenes[next_level.id], completed):
            next_level = None
        navigation = {
            "case_sequence": f"{package.title} · Escena {scene.number}",
            "game_back_url": f"/cases#{package.id}",
            "game_back_label": "Casos",
        }
    next_level_url = ""
    if next_level:
        next_level_url = next_level.url if scene else f"/level/{next_level.order}/"
    return render_page(
        "game", level.title, level.description,
        components={
            **SESSION,
            "header": "game/header",
            "board": "game/board",
            "roster": "game/roster",
            "help": "game/help",
            "level_tip": "game/level_tip",
            "result": "game/result",
            "walkthrough": "game/walkthrough",
            **({"developer_panel": "game/developer_panel"} if DEV_MODE else {}),
        },
        body_class="game-page",
        styles=("scenery", "game"),
        level_id=level.id,
        next_level_url=next_level_url,
        **navigation,
    )


@router.get("/recursos.html")
def legacy_resources_page():
    return RedirectResponse("/resources")


@router.get("/resources", response_class=HTMLResponse)
def resources_page(request: Request):
    if GUEST_ONLY:
        raise HTTPException(404)
    with closing(connect()) as db:
        if account_role(db, current_user(db, request)) != ADMIN_ROLE:
            raise HTTPException(403, "El catálogo de recursos requiere una cuenta de administrador.",
                                headers={"Cache-Control": "no-store"})
    response = render_page(
        "resources", "Catálogo de recursos", "Explora los recursos gráficos de Assoku.",
        styles=("scenery", "resources", "character-catalog"),
        portrait_equipment=portrait_equipment_data(),
    )
    response.headers["Cache-Control"] = "no-store"
    return response
