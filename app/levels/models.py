import json
from functools import cached_property
from hashlib import sha256
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, computed_field, model_validator

from ..config import FIRST_RELEASE, RESOURCES, STATIC


DEFAULT_LEVEL_TYPE = "clasico"
CASE_LEVEL_TYPE = "caso"
LEVEL_SLUG = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
LevelId = str
SupportTile = Literal["S", "A", "B", "P", "T", "C"]
catalog = json.loads((STATIC / "data" / "scenery.json").read_text(encoding="utf-8"))
SCENERY_ASSETS = {asset["id"]: asset for group in catalog["assetRooms"].values() for asset in group}
PORTRAIT_OUTFITS = frozenset(path.stem.removeprefix("outfit-")
                            for path in (RESOURCES / "personajes").glob("outfit-*.svg"))
PORTRAIT_HELMETS = frozenset(path.stem.removeprefix("helmet-")
                            for path in (RESOURCES / "personajes").glob("helmet-*.svg"))
PORTRAIT_PIECES = frozenset(path.stem.removeprefix("piece-")
                            for path in (RESOURCES / "personajes").glob("piece-*.svg"))


def scenery_symbol(asset: dict) -> str:
    return {"obstacle": "~" if asset.get("waterOnly") else "#",
            "support": asset.get("tile"), "decor": "."}[asset["role"]]


SEATED_TILES = frozenset("SBPT")
RoomId = Annotated[str, Field(pattern=r"^[A-Z]$")]
RoomTypeId = Annotated[str, Field(pattern=LEVEL_SLUG)]
Difficulty = Literal["very_easy", "easy", "medium", "hard", "expert"]
BOARD_SIZES = {"very_easy": 6, "easy": 8, "medium": 10, "hard": 12, "expert": 16}
MISSING_CELL = "-"
BLOCKED_TILES = frozenset({"#", "~", MISSING_CELL})
DIRECTION_ORDER = {
    "north": ((0, True),),
    "south": ((0, False),),
    "west": ((1, True),),
    "east": ((1, False),),
    "northeast": ((0, True), (1, False)),
    "northwest": ((0, True), (1, True)),
    "southeast": ((0, False), (1, False)),
    "southwest": ((0, False), (1, True)),
}


class LevelModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LevelSummary(LevelModel):
    id: LevelId = Field(pattern=LEVEL_SLUG)
    type: str = Field(default=DEFAULT_LEVEL_TYPE, pattern=LEVEL_SLUG)
    tags: list[Annotated[str, Field(pattern=LEVEL_SLUG)]] = Field(default_factory=list)
    theme: Literal["archive", "greenhouse", "museum", "arcade", "repair", "space", "train", "plane", "chess"] = "archive"
    order: int = Field(ge=1)
    release: str = Field(default=FIRST_RELEASE, pattern=r"^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$")
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    difficulty: Difficulty
    size: int = Field(ge=min(BOARD_SIZES.values()), le=max(BOARD_SIZES.values()))
    cover: str = Field(pattern=r"^[a-z0-9-]+\.svg$")

    @property
    def is_case_scene(self) -> bool:
        return self.type == CASE_LEVEL_TYPE

    @computed_field
    @property
    def url(self) -> str:
        return f"/level/{self.id}/"

    @model_validator(mode="after")
    def validate_size(self):
        expected = 8 if self.theme == "chess" else BOARD_SIZES[self.difficulty]
        if self.size != expected:
            if self.theme == "chess":
                raise ValueError("El ajedrez requiere un tablero de 8 × 8.")
            raise ValueError(f"La dificultad {self.difficulty} requiere un tablero de {expected} × {expected}.")
        return self


class RoomType(LevelModel):
    id: RoomTypeId
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Room(LevelModel):
    id: RoomId
    name: str = Field(min_length=1)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    room_type: RoomTypeId | None = None
    floor: Literal[
        "arena", "piedra", "cesped", "madera", "baldosa", "asfalto", "agua", "pista", "parquet", "adoquin",
        "aleacion-orbital", "cubierta-orbital", "rejilla-tecnica", "pasarela-orbital",
        "tablon-ferroviario", "hierro-remachado",
        "piso-carga-aerea", "moqueta-cabina",
        "damero-ajedrez",
    ] = "baldosa"
    obstacle_asset: str = "caja"
    rug_asset: Literal["alfombra", "alfombra-cuadros"] = "alfombra"

    @model_validator(mode="after")
    def validate_obstacle(self):
        asset = SCENERY_ASSETS.get(self.obstacle_asset)
        if (not asset or asset["role"] != "obstacle" or asset.get("waterOnly")
                or asset.get("shape", ["#"]) != ["#"] or asset.get("size", [1, 1]) != [1, 1]):
            raise ValueError("obstacle_asset debe ser un obstáculo de una casilla. Usa scenery para los demás.")
        return self


class SceneryPlacement(LevelModel):
    asset: str
    row: int = Field(ge=1)
    column: int = Field(ge=1)
    shape: list[Annotated[str, Field(pattern=r"^[.#]+$")]] | None = Field(default=None, min_length=1)

    def footprint(self):
        asset = SCENERY_ASSETS[self.asset]
        width, height = asset.get("size", [1, 1])
        shape = self.shape or asset.get("shape", ["#" * width] * height)
        return [(self.row - 1 + y, self.column - 1 + x)
                for y, line in enumerate(shape) for x, tile in enumerate(line) if tile == "#"]

    @model_validator(mode="after")
    def validate_asset(self):
        asset = SCENERY_ASSETS.get(self.asset)
        if not asset:
            raise ValueError(f"El recurso {self.asset} no existe en Recursos.")
        if self.shape is not None and (not asset.get("modular") or not self.footprint()):
            raise ValueError("La forma personalizada exige un recurso modular y al menos una casilla ocupada.")
        return self


class ArchitecturalEdge(LevelModel):
    row: int = Field(ge=1)
    column: int = Field(ge=1)
    side: Literal["east", "south"]
    kind: Literal["door", "window", "railing", "opening"]


class RoomBoundary(LevelModel):
    rooms: tuple[RoomId, RoomId]
    kind: Literal["railing", "rim", "line"]


class AxisClue(LevelModel):
    kind: Literal["row", "column"]
    number: int = Field(ge=1)


class ObjectClue(LevelModel):
    kind: Literal["on", "next_to"]
    object: SupportTile | Literal["#", "~"]
    asset: str | None = None

    @model_validator(mode="after")
    def validate_object(self):
        if self.kind == "on" and self.object in BLOCKED_TILES:
            raise ValueError("Una persona no puede colocarse sobre un obstáculo ni sobre el agua.")
        if self.object == "#" and self.asset is None:
            raise ValueError("La pista debe identificar el objeto con asset.")
        if self.asset is not None:
            asset = SCENERY_ASSETS.get(self.asset)
            if not asset or scenery_symbol(asset) != self.object:
                raise ValueError("asset debe identificar un objeto que corresponda al símbolo indicado.")
        return self


class RoomClue(LevelModel):
    kind: Literal["room"]
    room: RoomId


class RoomTypeClue(LevelModel):
    kind: Literal["room_type"]
    room_type: RoomTypeId


class RoomCornerClue(LevelModel):
    kind: Literal["room_corner"]


class PersonClue(LevelModel):
    person: RoomId


class DirectionClue(PersonClue):
    kind: Literal["north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest"]


class CompanyClue(PersonClue):
    kind: Literal["same_room", "alone_with"]


class AxisDistanceClue(PersonClue):
    kind: Literal["row_distance", "column_distance"]
    distance: int = Field(ge=1)

    @property
    def axis(self) -> int:
        return 0 if self.kind == "row_distance" else 1


class ChessSquareColorClue(LevelModel):
    kind: Literal["chess_square_color"]
    color: Literal["light", "dark"]


class ChessDiagonalClue(PersonClue):
    kind: Literal["chess_diagonal"]

    @staticmethod
    def matches(first: tuple[int, int], second: tuple[int, int]) -> bool:
        return abs(first[0] - second[0]) == abs(first[1] - second[1]) > 0


class ChessCaptureClue(PersonClue):
    kind: Literal["chess_capture"]


PositionClue = AxisClue | ObjectClue | RoomClue | RoomTypeClue | RoomCornerClue | ChessSquareColorClue
Clue = Annotated[
    PositionClue | DirectionClue | CompanyClue | AxisDistanceClue | ChessDiagonalClue | ChessCaptureClue,
    Field(discriminator="kind"),
]


class SeatedRule(LevelModel):
    kind: Literal["seated_exactly"]
    count: int = Field(ge=0)


class RoomCountRule(LevelModel):
    kind: Literal["room_exactly"]
    room: RoomId
    count: int = Field(ge=0)


class EmptyRoomsRule(LevelModel):
    kind: Literal["empty_rooms_exactly"]
    count: int = Field(ge=0)


class RoomAccessRule(LevelModel):
    kind: Literal["room_access"]
    room: RoomId
    group: str = Field(min_length=1)


class AccompaniedRule(LevelModel):
    kind: Literal["everyone_accompanied"]



class ChessCheckRule(LevelModel):
    kind: Literal["chess_check"]


BoardRule = Annotated[
    SeatedRule | RoomCountRule | EmptyRoomsRule | RoomAccessRule | AccompaniedRule | ChessCheckRule,
    Field(discriminator="kind"),
]


class Participant(LevelModel):
    name: str = Field(min_length=1)
    initial: RoomId
    sex: Literal["male", "female"] | None = None
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    clues: list[Clue] | None = Field(min_length=1)
    group: str | None = Field(default=None, min_length=1)
    outfit: str | None = None
    helmet: str | None = None
    piece: str | None = None
    is_evidence: bool = False

    @model_validator(mode="after")
    def validate_portrait_equipment(self):
        if self.is_evidence and (self.clues is not None or self.group or self.sex or self.outfit or self.helmet or self.piece):
            raise ValueError("La ficha Pista no tiene pistas propias ni atributos de una persona.")
        if self.outfit is not None and self.outfit not in PORTRAIT_OUTFITS:
            raise ValueError("La vestimenta debe identificar una capa de retrato existente.")
        if self.helmet is not None and self.helmet not in PORTRAIT_HELMETS:
            raise ValueError("El casco debe identificar una capa de retrato existente.")
        if self.piece is not None and self.piece not in PORTRAIT_PIECES:
            raise ValueError("La pieza debe identificar una ilustración de ajedrez existente.")
        return self


class PlayableLevel(LevelSummary):
    version: Literal[2]
    rooms: list[Room] = Field(min_length=1)
    room_types: list[RoomType] = Field(default_factory=list)
    room_map: list[str]
    tiles: list[str]
    scenery: list[SceneryPlacement] = Field(default_factory=list)
    architecture: list[ArchitecturalEdge] = Field(default_factory=list)
    boundaries: list[RoomBoundary] = Field(default_factory=list)
    participants: list[Participant]
    rules: list[BoardRule] = Field(default_factory=list)

    @computed_field
    @cached_property
    def board_revision(self) -> str:
        layout = self.model_dump(mode="json", include={
            "version": True, "size": True, "room_map": True, "tiles": True, "rules": True,
            "scenery": True,
            "rooms": {"__all__": {"id", "room_type", "obstacle_asset", "rug_asset"}},
            "participants": {"__all__": {"initial", "group", "piece", "clues"}},
        })
        return sha256(json.dumps(layout, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

    @model_validator(mode="after")
    def validate_board(self):
        for grid in (self.room_map, self.tiles):
            if len(grid) != self.size or any(len(row) != self.size for row in grid):
                raise ValueError("Cada mapa debe tener las dimensiones indicadas en size.")
        codes = {room.id for room in self.rooms}
        if len(codes) != len(self.rooms) or set("".join(self.room_map)) - {MISSING_CELL} != codes:
            raise ValueError("El mapa debe utilizar exactamente los identificadores de sala declarados.")
        type_ids = {room_type.id for room_type in self.room_types}
        if len(type_ids) != len(self.room_types):
            raise ValueError("Los identificadores de tipo de sala deben ser únicos.")
        used_type_ids = {room.room_type for room in self.rooms if room.room_type is not None}
        if used_type_ids - type_ids:
            raise ValueError("Una sala hace referencia a un tipo de sala no declarado.")
        if set("".join(self.tiles)) - (set(".SABPTC") | BLOCKED_TILES):
            raise ValueError("El mapa de objetos contiene símbolos desconocidos.")
        if any((room == MISSING_CELL) != (tile == MISSING_CELL)
               for rooms, tiles in zip(self.room_map, self.tiles) for room, tile in zip(rooms, tiles)):
            raise ValueError("Las casillas ausentes deben marcarse con '-' en room_map y tiles.")
        neighboring_rooms = {
            frozenset((room, self.room_map[yy][xx]))
            for y, row in enumerate(self.room_map)
            for x, room in enumerate(row)
            for yy, xx in ((y + 1, x), (y, x + 1))
            if yy < self.size and xx < self.size and room != self.room_map[yy][xx]
            and room != MISSING_CELL and self.room_map[yy][xx] != MISSING_CELL
        }
        pairs = [frozenset(boundary.rooms) for boundary in self.boundaries]
        if len(set(pairs)) != len(pairs) or set(pairs) - neighboring_rooms:
            raise ValueError("Cada límite debe separar dos salas vecinas y declararse una sola vez.")
        edges = set()
        for edge in self.architecture:
            y, x = edge.row - 1, edge.column - 1
            next_y, next_x = y + (edge.side == "south"), x + (edge.side == "east")
            if next_y >= self.size or next_x >= self.size:
                raise ValueError("Cada elemento de architecture debe separar dos salas del tablero.")
            adjacent = {self.room_map[y][x], self.room_map[next_y][next_x]}
            if len(adjacent) != 2 or MISSING_CELL in adjacent:
                raise ValueError("Cada elemento de architecture debe separar dos salas del tablero.")
            if (y, x, edge.side) in edges:
                raise ValueError("Dos elementos de architecture ocupan el mismo borde.")
            edges.add((y, x, edge.side))
            if edge.kind in ("door", "opening") and {self.tiles[y][x], self.tiles[next_y][next_x]} & BLOCKED_TILES:
                raise ValueError("Las puertas y los pasos deben unir dos casillas transitables.")
        for y, x in self.scenery_cells:
            if not (0 <= y < self.size and 0 <= x < self.size):
                raise ValueError("Un recurso de scenery sale del tablero.")
            if self.tiles[y][x] == MISSING_CELL:
                raise ValueError("Un recurso de scenery ocupa una casilla ausente.")
        for placement in self.scenery:
            asset = SCENERY_ASSETS[placement.asset]
            cells = placement.footprint()
            expected_tile = scenery_symbol(asset)
            if any(self.tiles[y][x] != expected_tile for y, x in cells):
                raise ValueError(f"El recurso {placement.asset} debe ocupar casillas {expected_tile}.")
            if len({self.room_map[y][x] for y, x in cells}) != 1:
                raise ValueError(f"La huella de {placement.asset} debe estar dentro de una sola zona.")
        if any(tile == "C" and (y, x) not in self.scenery_cells
               for y, row in enumerate(self.tiles) for x, tile in enumerate(row)):
            raise ValueError("Cada casilla de cama debe pertenecer a una cama declarada en scenery.")
        for code in codes:
            cells = {(y, x) for y, row in enumerate(self.room_map) for x, value in enumerate(row) if value == code}
            pending = [cells.pop()]
            while pending:
                y, x = pending.pop()
                for neighbor in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                    if neighbor in cells:
                        cells.remove(neighbor)
                        pending.append(neighbor)
            if cells:
                raise ValueError(f"La sala {code} debe estar conectada por lados.")
        initials = {person.initial for person in self.participants}
        victims = [person for person in self.participants if person.clues is None and not person.is_evidence]
        if len(self.participants) != self.size or len(initials) != self.size:
            raise ValueError("Debe haber una persona por fila e iniciales únicas.")
        if len(victims) != (0 if self.is_case_scene else 1):
            raise ValueError("Las escenas de un caso no tienen ficha de víctima. Los niveles individuales requieren una.")
        evidence = [piece.initial for piece in self.participants if piece.is_evidence]
        if len(evidence) > int(self.is_case_scene):
            raise ValueError("Solo las escenas de un caso pueden tener una ficha Pista.")
        for person in self.participants:
            for clue in person.clues or []:
                if isinstance(clue, AxisClue) and clue.number > self.size:
                    raise ValueError("La fila o columna de la pista está fuera del tablero.")
                if isinstance(clue, RoomClue) and clue.room not in codes:
                    raise ValueError("La pista hace referencia a una sala inexistente.")
                if isinstance(clue, RoomTypeClue) and clue.room_type not in used_type_ids:
                    raise ValueError("La pista hace referencia a un tipo sin salas en el plano.")
                if isinstance(clue, PersonClue) and (clue.person == person.initial or clue.person not in initials
                                                     or clue.person in evidence):
                    raise ValueError("La pista debe hacer referencia a otra persona del nivel.")
                if isinstance(clue, AxisDistanceClue) and clue.distance >= self.size:
                    raise ValueError("La distancia de filas o columnas indicada supera el tablero.")
                if isinstance(clue, (ChessSquareColorClue, ChessDiagonalClue)) and self.theme != "chess":
                    raise ValueError("La pista requiere un tablero de ajedrez.")

                if isinstance(clue, ChessCaptureClue):
                    target = next((other for other in self.participants if other.initial == clue.person), None)
                    if not person.piece or not target or not target.piece or (
                        person.piece.split("-", 1)[0] == target.piece.split("-", 1)[0]
                    ):
                        raise ValueError("La captura de ajedrez requiere dos piezas de bandos opuestos.")
        groups = {person.group for person in self.participants if person.group}
        for rule in self.rules:
            if isinstance(rule, (RoomCountRule, RoomAccessRule)) and rule.room not in codes:
                raise ValueError("Una regla hace referencia a una sala inexistente.")
            if isinstance(rule, RoomAccessRule) and rule.group not in groups:
                raise ValueError("La regla de acceso hace referencia a un grupo inexistente.")
            if isinstance(rule, (SeatedRule, RoomCountRule)) and rule.count > self.size:
                raise ValueError("Una cuota supera el número de participantes.")
            if isinstance(rule, EmptyRoomsRule) and rule.count > len(codes):
                raise ValueError("La cuota de salas vacías supera el número de salas.")
        return self

    @cached_property
    def scenery_cells(self) -> dict[tuple[int, int], str]:
        cells = {}
        for placement in self.scenery:
            for cell in placement.footprint():
                if cell in cells:
                    raise ValueError("Dos recursos de scenery se superponen.")
                cells[cell] = placement.asset
        return cells


class SceneEvidence(LevelModel):
    title: str = Field(min_length=1)
    format: Literal[
        "wrench", "loan-slip", "reservation", "envelope", "tape", "ledger",
        "train-jack", "train-freight-slip", "train-reservation", "train-hold", "train-order", "train-ledger",
        "plane-strap", "plane-boarding-pass", "plane-flight-log",
    ]
    deduction: str | None = Field(default=None, min_length=1)


class SceneLead(LevelModel):
    kind: Literal["lead"]
    text: str = Field(min_length=1)
    evidence: SceneEvidence | None = None


class SceneCulprit(LevelModel):
    kind: Literal["culprit"]
    room: RoomId | None = None
    person: RoomId | None = None
    evidence: SceneEvidence | None = None

    @model_validator(mode="after")
    def validate_identity(self):
        if (self.room is None) == (self.person is None):
            raise ValueError("El desenlace debe identificar a una persona o la sala donde estaba.")
        return self


class Level(PlayableLevel):
    solution: dict[RoomId, int]
    case_resolution: Annotated[SceneLead | SceneCulprit, Field(discriminator="kind")] | None = None

    @model_validator(mode="after")
    def validate_solution(self):
        if self.is_case_scene != (self.case_resolution is not None):
            raise ValueError("Cada escena de un caso debe declarar su desenlace.")
        living = {person.initial for person in self.participants if not person.is_evidence}
        if isinstance(resolution := self.case_resolution, SceneCulprit):
            if resolution.person is not None and resolution.person not in living:
                raise ValueError("El desenlace debe identificar a una persona de la escena.")
            if resolution.room and not any(
                isinstance(rule, RoomCountRule) and rule.room == resolution.room and rule.count == 1
                for rule in self.rules
            ):
                raise ValueError("La sala que identifica al culpable debe tener exactamente una persona.")
        if self.solution.keys() != {person.initial for person in self.participants}:
            raise ValueError("La solución debe ubicar a todas las personas.")
        if any(index < 0 or index >= self.size ** 2 for index in self.solution.values()):
            raise ValueError("La solución contiene una casilla fuera del tablero.")
        positions = {person: divmod(index, self.size) for person, index in self.solution.items()}
        if any(len({position[axis] for position in positions.values()}) != self.size for axis in (0, 1)):
            raise ValueError("La solución debe usar cada fila y columna una sola vez.")
        for person in self.participants:
            y, x = positions[person.initial]
            tile = self.tiles[y][x]
            if tile in BLOCKED_TILES:
                raise ValueError("La solución coloca una persona en una casilla bloqueada.")
            for clue in person.clues or []:
                if isinstance(clue, DirectionClue):
                    first, second = positions[person.initial], positions[clue.person]
                    matches = all(
                        first[axis] < second[axis] if ascending else first[axis] > second[axis]
                        for axis, ascending in DIRECTION_ORDER[clue.kind]
                    )
                elif isinstance(clue, AxisDistanceClue):
                    matches = abs(positions[person.initial][clue.axis] - positions[clue.person][clue.axis]) == clue.distance
                elif isinstance(clue, ChessDiagonalClue):
                    matches = clue.matches((y, x), positions[clue.person])
                elif isinstance(clue, ChessCaptureClue):
                    matches = self.can_chess_capture(person.initial, (y, x), positions[clue.person])
                elif isinstance(clue, CompanyClue):
                    zone = self.room_map[y][x]
                    yy, xx = positions[clue.person]
                    matches = self.room_map[yy][xx] == zone
                    if clue.kind == "alone_with":
                        matches = matches and sum(self.room_map[r][c] == zone for initial, (r, c) in positions.items()
                                                  if initial in living) == 2
                else:
                    matches = self.matches_position_clue(clue, (y, x))
                if not matches:
                    raise ValueError(f"La solución contradice una pista de {person.name}.")
        if not self.matches_board_rules(positions) or (not self.is_case_scene and len(self.victim_companions()) != 1):
            raise ValueError("La solución contradice las reglas generales o de la víctima.")
        return self

    def matches_board_rules(self, positions: dict[str, tuple[int, int]]) -> bool:
        positions = {person.initial: positions[person.initial] for person in self.participants if not person.is_evidence}
        occupied = {person: self.room_map[y][x] for person, (y, x) in positions.items()}
        counts = {room.id: sum(zone == room.id for zone in occupied.values()) for room in self.rooms}
        for rule in self.rules:
            if isinstance(rule, SeatedRule):
                matches = sum(self.tiles[y][x] in SEATED_TILES for y, x in positions.values()) == rule.count
            elif isinstance(rule, RoomCountRule):
                matches = counts[rule.room] == rule.count
            elif isinstance(rule, EmptyRoomsRule):
                matches = sum(count == 0 for count in counts.values()) == rule.count
            elif isinstance(rule, RoomAccessRule):
                matches = all(person.group == rule.group for person in self.participants
                              if occupied.get(person.initial) == rule.room)
            elif isinstance(rule, ChessCheckRule):
                matches = True
            else:
                matches = all(count != 1 for count in counts.values())
            if not matches:
                return False
        return True

    def matches_position_clue(self, clue: PositionClue, cell: tuple[int, int]) -> bool:
        y, x = cell
        if isinstance(clue, AxisClue):
            return clue.number == (y if clue.kind == "row" else x) + 1
        if isinstance(clue, ChessSquareColorClue):
            return clue.color == ("dark" if (y + x) % 2 else "light")
        zone = self.room_map[y][x]
        if isinstance(clue, RoomClue):
            return clue.room == zone
        if isinstance(clue, RoomTypeClue):
            return any(room.id == zone and room.room_type == clue.room_type for room in self.rooms)
        if isinstance(clue, RoomCornerClue):
            vertical_edge = (y == 0 or self.room_map[y - 1][x] != zone
                             or y == self.size - 1 or self.room_map[y + 1][x] != zone)
            horizontal_edge = (x == 0 or self.room_map[y][x - 1] != zone
                               or x == self.size - 1 or self.room_map[y][x + 1] != zone)
            return self.tiles[y][x] not in BLOCKED_TILES and vertical_edge and horizontal_edge
        if clue.kind == "on":
            return self.tiles[y][x] == clue.object and (
                clue.asset is None or self.scenery_cells.get((y, x)) == clue.asset
            )
        default_obstacle = (next(room.obstacle_asset for room in self.rooms if room.id == zone)
                            if clue.object == "#" and clue.asset is not None else None)
        return any(
            0 <= yy < self.size and 0 <= xx < self.size
            and self.room_map[yy][xx] == zone and self.tiles[yy][xx] == clue.object
            and (clue.asset is None or self.scenery_cells.get((yy, xx), default_obstacle) == clue.asset)
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1))
        )

    def can_chess_capture(self, attacker_initial: str, start: tuple[int, int], target: tuple[int, int]) -> bool:
        if start == target:
            return False
        attacker = next(person for person in self.participants if person.initial == attacker_initial)
        if not attacker.piece:
            return False
        kind = attacker.piece.split("-", 1)[-1]
        dy = target[0] - start[0]
        dx = target[1] - start[1]
        abs_dy, abs_dx = abs(dy), abs(dx)
        if kind == "knight":
            return {abs_dy, abs_dx} == {1, 2}
        if kind == "king":
            return max(abs_dy, abs_dx) == 1
        if kind == "bishop" and abs_dy != abs_dx:
            return False
        if kind == "queen" and not (abs_dy == abs_dx or dy == 0 or dx == 0):
            return False
        step_y = (dy > 0) - (dy < 0)
        step_x = (dx > 0) - (dx < 0)
        steps = max(abs_dy, abs_dx)
        return all(
            self.tiles[start[0] + step * step_y][start[1] + step * step_x] not in BLOCKED_TILES
            for step in range(1, steps)
        )

    def victim_companions(self):
        victim = next(person for person in self.participants if person.clues is None)
        y, x = divmod(self.solution[victim.initial], self.size)
        if any(isinstance(rule, ChessCheckRule) for rule in self.rules):
            victim_team = (victim.piece or "").split("-", 1)[0]
            return [
                person for person in self.participants
                if person.initial != victim.initial and person.piece
                and person.piece.split("-", 1)[0] != victim_team
                and self.can_chess_capture(person.initial, divmod(self.solution[person.initial], self.size), (y, x))
            ]
        room = self.room_map[y][x]
        return [
            person for person in self.participants
            if person.initial != victim.initial
            and self.room_map[self.solution[person.initial] // self.size][self.solution[person.initial] % self.size] == room
        ]

    def scene_culprit(self, resolution: SceneCulprit) -> str:
        if resolution.person:
            return resolution.person
        culprit, = (
            person.initial for person in self.participants
            if not person.is_evidence and self.room_map[self.solution[person.initial] // self.size]
            [self.solution[person.initial] % self.size] == resolution.room
        )
        return culprit
