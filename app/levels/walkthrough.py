from collections.abc import Iterator
from string import ascii_uppercase

from pydantic import BaseModel, Field

from .models import (
    BLOCKED_TILES,
    DIRECTION_ORDER,
    SEATED_TILES,
    AccompaniedRule,
    AxisDistanceClue,
    ChessCaptureClue,
    ChessCheckRule,
    ChessDiagonalClue,
    CompanyClue,
    DirectionClue,
    EmptyRoomsRule,
    Level,
    PersonClue,
    RoomAccessRule,
    RoomCountRule,
    SeatedRule,
)


Cell = tuple[int, int]
Domains = dict[str, set[Cell]]
DIRECTION_LABELS = {
    "north": "norte", "south": "sur", "west": "oeste", "east": "este",
    "northeast": "noreste", "northwest": "noroeste",
    "southeast": "sureste", "southwest": "suroeste",
}


class SolutionStep(BaseModel):
    title: str
    text: str
    details: list[str] = Field(default_factory=list)
    person: str | None = None
    positions: dict[str, int] = Field(default_factory=dict)


class Contradiction(Exception):
    pass


def coordinates(cell: Cell) -> str:
    return f"{ascii_uppercase[cell[1]]}{cell[0] + 1}"


def explain(reason: str, outcome: str) -> str:
    return f"Ya que {reason}, entonces {outcome}."


class Walkthrough:
    def __init__(self, level: Level):
        self.level = level
        self.people = {p.initial: p for p in sorted(level.participants, key=lambda p: p.name)}
        self.evidence = next((p.initial for p in self.people.values() if p.is_evidence), None)
        self.victim = next((p.initial for p in self.people.values() if p.clues is None and not p.is_evidence), None)
        self.zones = {room.id: room.name for room in level.rooms}
        self.free = {(y, x) for y, row in enumerate(level.tiles) for x, tile in enumerate(row) if tile not in BLOCKED_TILES}
        self.room_cells = {
            zone: {(y, x) for y, x in self.free if level.room_map[y][x] == zone} for zone in self.zones
        }
        self.seats = {(y, x) for y, x in self.free if level.tiles[y][x] in SEATED_TILES}
        self.room_rules = [rule for rule in level.rules if isinstance(rule, (RoomCountRule, EmptyRoomsRule, AccompaniedRule))]
        self.chess_check = any(isinstance(rule, ChessCheckRule) for rule in level.rules)
        self.relatives = [
            (initial, clue) for initial, p in self.people.items()
            for clue in p.clues or () if isinstance(clue, PersonClue)
        ]

    def name(self, initial: str) -> str:
        return f"[[{initial}]]"

    def confirmed(self, domains: Domains) -> dict[str, int]:
        positions = {}
        for person, cells in domains.items():
            if len(cells) == 1:
                (y, x), = cells
                positions[person] = y * self.level.size + x
        return positions

    def possibilities(self, initial: str, cells: set[Cell]) -> str:
        name = self.name(initial)
        if len(cells) <= 3:
            options = " o ".join(map(coordinates, sorted(cells)))
            return f"{name} solo puede estar en {options}"
        return f"a {name} le quedan {len(cells)} casillas posibles"

    def restrict(self, domains: Domains, initial: str, allowed: set[Cell], reason: str = "") -> bool:
        old = domains[initial]
        new = old & allowed
        if not new:
            message = f"{self.name(initial)} se queda sin casillas posibles"
            raise Contradiction(explain(reason, message) if reason else f"{message}.")
        if new == old:
            return False
        domains[initial] = new
        return True

    def occupancy(self, domains: Domains, cells: set[Cell]) -> tuple[list[str], list[str]]:
        forced = [person for person, options in domains.items() if options <= cells]
        possible = [person for person, options in domains.items() if options & cells]
        return forced, possible

    def apply_pair(self, domains: Domains, first: str,
                   clue: CompanyClue | AxisDistanceClue | ChessDiagonalClue | ChessCaptureClue) -> Iterator[str]:
        second = clue.person
        if isinstance(clue, ChessCaptureClue):
            reason = f"{self.name(first)} podría capturar a {self.name(second)}"
        elif isinstance(clue, ChessDiagonalClue):
            reason = f"{self.name(first)} está en la misma diagonal que {self.name(second)}"
        if isinstance(clue, (ChessCaptureClue, ChessDiagonalClue)):
            def matches(start: Cell, target: Cell) -> bool:
                if isinstance(clue, ChessDiagonalClue):
                    return clue.matches(start, target)
                return self.level.can_chess_capture(first, start, target)

            first_allowed = {
                cell for cell in domains[first]
                if any(matches(cell, target) for target in domains[second])
            }
            second_allowed = {
                target for target in domains[second]
                if any(matches(cell, target) for cell in domains[first])
            }
            yield from self.narrow_together(domains, iter(((first, first_allowed), (second, second_allowed))), reason)
            return
        if isinstance(clue, AxisDistanceClue):
            singular = "fila" if clue.axis == 0 else "columna"
            distance = {1: f"una {singular}", 2: f"dos {singular}s"}.get(clue.distance, f"{clue.distance} {singular}s")
            reason = f"{self.name(first)} está a {distance} de {self.name(second)}"
            options = []
            for person, other in ((first, second), (second, first)):
                allowed = {cell[clue.axis] + offset for cell in domains[other] for offset in (-clue.distance, clue.distance)}
                options.append((person, {cell for cell in domains[person] if cell[clue.axis] in allowed}))
            yield from self.narrow_together(domains, iter(options), reason)
            return

        alone = clue.kind == "alone_with"
        relationship = "a solas con" if alone else "en la misma sala que"
        reason = f"{self.name(first)} está {relationship} {self.name(second)}"
        shared = set()
        for cells in self.room_cells.values():
            if not (domains[first] & cells and domains[second] & cells):
                continue
            if alone and any(options <= cells for person, options in domains.items() if person not in (first, second)):
                continue
            shared.update(cells)
        yield from self.narrow_together(domains, iter(((first, shared), (second, shared))), reason)
        if alone:
            for cells in self.room_cells.values():
                if domains[first] <= cells:
                    yield from self.apply_count(domains, cells, {2}, reason)
                    break

    def narrow_together(
        self, domains: Domains, options: Iterator[tuple[str, set[Cell]]], reason: str, *, fallback: str = "",
    ) -> Iterator[str]:
        changed = [person for person, allowed in options if self.restrict(domains, person, allowed, reason)]
        if not changed:
            return
        placed = [person for person in changed if len(domains[person]) == 1]
        narrowed = [person for person in changed if len(domains[person]) <= 3]
        if fallback and not narrowed:
            yield explain(reason, fallback)
            return
        outcomes = [self.possibilities(person, domains[person]) for person in placed or narrowed or changed]
        outcome = " y ".join((", ".join(outcomes[:-1]), outcomes[-1])) if len(outcomes) > 1 else outcomes[0]
        yield explain(reason, outcome)

    def apply_count(self, domains: Domains, cells: set[Cell], allowed: set[int], reason: str) -> Iterator[str]:
        forced, possible = self.occupancy(domains, cells)
        counts = allowed.intersection(range(len(forced), len(possible) + 1))
        if not counts:
            raise Contradiction(f"{reason}. El recuento solo puede estar entre {len(forced)} y {len(possible)}.")
        if min(counts) == len(possible) and len(forced) < len(possible):
            people = ", ".join(map(self.name, possible))
            yield from self.narrow_together(domains, ((p, cells) for p in possible),
                                            f"{reason} y solo pueden cumplirlo estas personas ({people})")
        if max(counts) == len(forced) and len(forced) < len(possible):
            if forced:
                people = ", ".join(map(self.name, forced))
                reason = f"{reason} y los lugares ya están reservados para {people}"
            yield from self.narrow_together(domains, ((p, domains[p] - cells) for p in possible if p not in forced),
                                            reason)

    def apply_room_rules(self, domains: Domains) -> Iterator[str]:
        if not self.room_rules:
            return
        counts = set(range(len(domains) + 1))
        allowed = {zone: counts.copy() for zone in self.zones}
        reasons: dict[str, str] = {}
        empty_target = None
        for rule in self.room_rules:
            if isinstance(rule, RoomCountRule):
                allowed[rule.room] &= {rule.count}
                room = self.zones[rule.room]
                people = "1 persona" if rule.count == 1 else f"{rule.count} personas"
                reasons[rule.room] = f"en «{room}» debe haber exactamente {people}"
            elif isinstance(rule, AccompaniedRule):
                for zone, values in allowed.items():
                    values.discard(1)
                    reasons.setdefault(zone, f"en «{self.zones[zone]}» nadie puede estar a solas")
            else:
                if empty_target is not None and empty_target != rule.count:
                    raise Contradiction("Las cuotas de salas vacías se contradicen.")
                empty_target = rule.count

        for zone, cells in self.room_cells.items():
            if zone in reasons:
                yield from self.apply_count(domains, cells, allowed[zone], reasons[zone])
        if empty_target is None:
            return
        options = {}
        for zone, cells in self.room_cells.items():
            forced, possible = self.occupancy(domains, cells)
            options[zone] = allowed[zone].intersection(range(len(forced), len(possible) + 1))
        empty = {zone for zone, values in options.items() if values == {0}}
        can_be_empty = {zone for zone, values in options.items() if 0 in values}
        if not len(empty) <= empty_target <= len(can_be_empty):
            raise Contradiction(f"Deben quedar {empty_target} salas vacías, con un rango posible de {len(empty)} a {len(can_be_empty)}.")
        if len(empty) == empty_target:
            for zone in self.zones:
                if zone in can_be_empty - empty:
                    reason = f"ya se cumple la cuota de salas vacías y «{self.zones[zone]}» debe estar ocupada"
                    yield from self.apply_count(domains, self.room_cells[zone], options[zone] - {0}, reason)
        elif len(can_be_empty) == empty_target:
            names = ", ".join(f"«{self.zones[zone]}»" for zone in self.zones if zone in can_be_empty)
            for zone in self.zones:
                if zone in can_be_empty - empty:
                    reason = f"la cuota de salas vacías se completa dejando vacías las únicas candidatas ({names})"
                    yield from self.apply_count(domains, self.room_cells[zone], {0}, reason)

    def propagate(self, domains: Domains) -> Iterator[str]:
        for rule in self.level.rules:
            if isinstance(rule, RoomAccessRule):
                room = self.zones[rule.room]
                options = ((p, domains[p] - self.room_cells[rule.room])
                           for p in domains if self.people[p].group != rule.group)
                reason = f"solo el grupo «{rule.group}» puede estar en «{room}»"
                fallback = f"se descartan las casillas de «{room}» para quienes no pertenecen a ese grupo"
                yield from self.narrow_together(domains, options, reason, fallback=fallback)

        while True:
            before = sum(map(len, domains.values()))
            for axis, label in enumerate(("fila", "columna")):
                owners = {}
                for initial, cells in domains.items():
                    indices = {cell[axis] for cell in cells}
                    if len(indices) == 1:
                        index, = indices
                        if index in owners:
                            marker = ascii_uppercase[index] if axis else index + 1
                            raise Contradiction(f"{self.name(owners[index])} y {self.name(initial)} necesitarían la misma {label} {marker}.")
                        owners[index] = initial
                for index, owner in owners.items():
                    marker = ascii_uppercase[index] if axis else index + 1
                    reason = f"{self.name(owner)} ocupa la {label} {marker} y esta no se puede compartir"
                    if len(domains[owner]) == 1:
                        cell, = domains[owner]
                        reason = f"{self.name(owner)} está en {coordinates(cell)} y la {label} {marker} no se puede compartir"
                    options = (
                        (initial, {cell for cell in cells if cell[axis] != index})
                        for initial, cells in domains.items() if initial != owner
                    )
                    yield from self.narrow_together(
                        domains, options, reason, fallback=f"se descarta la {label} {marker} para las demás personas",
                    )

                axis_domains = {p: {cell[axis] for cell in cells} for p, cells in domains.items()}
                for index in range(self.level.size) if self.evidence is None else ():
                    candidates = [p for p, indices in axis_domains.items() if index in indices]
                    marker = ascii_uppercase[index] if axis else index + 1
                    if not candidates:
                        raise Contradiction(f"La {label} {marker} se queda sin ocupante.")
                    if len(candidates) == 1:
                        person, = candidates
                        reason = f"solo {self.name(person)} puede ocupar la {label} {marker} y debe haber alguien en ella"
                        allowed = {cell for cell in domains[person] if cell[axis] == index}
                        if self.restrict(domains, person, allowed, reason):
                            yield explain(reason, self.possibilities(person, domains[person]))
                pairs = {}
                for person, cells in domains.items():
                    indices = frozenset(cell[axis] for cell in cells)
                    if len(indices) == 2:
                        pairs.setdefault(indices, []).append(person)
                for indices, people in pairs.items():
                    if len(people) < 2:
                        continue
                    markers = [ascii_uppercase[i] if axis else str(i + 1) for i in sorted(indices)]
                    names = " y ".join(map(self.name, people))
                    reason = f"{names} solo pueden repartirse las {label}s {' y '.join(markers)}"
                    if len(people) > 2:
                        raise Contradiction(reason)
                    options = (
                        (p, {cell for cell in cells if cell[axis] not in indices})
                        for p, cells in domains.items() if p not in people
                    )
                    yield from self.narrow_together(
                        domains, options, reason, fallback=f"esas {label}s quedan reservadas para {names}",
                    )

            for first, clue in self.relatives:
                if not isinstance(clue, DirectionClue):
                    yield from self.apply_pair(domains, first, clue)
                    continue
                second = clue.person
                direction = DIRECTION_LABELS[clue.kind]
                reason = f"{self.name(first)} debe estar al {direction} de {self.name(second)}"
                for axis, ascending in DIRECTION_ORDER[clue.kind]:
                    low, high = (first, second) if ascending else (second, first)
                    limit_low = min(cell[axis] for cell in domains[low])
                    limit_high = max(cell[axis] for cell in domains[high])
                    options = iter((
                        (low, {c for c in domains[low] if c[axis] < limit_high}),
                        (high, {c for c in domains[high] if c[axis] > limit_low}),
                    ))
                    yield from self.narrow_together(domains, options, reason)

            for rule in self.level.rules:
                if isinstance(rule, SeatedRule):
                    if rule.count == 0:
                        reason = "nadie puede estar sentado"
                    elif rule.count == 1:
                        reason = "solo una persona puede estar sentada"
                    else:
                        reason = f"debe haber exactamente {rule.count} personas sentadas"
                    yield from self.apply_count(domains, self.seats, {rule.count}, reason)
            yield from self.apply_room_rules(domains)

            for zone, cells in self.room_cells.items():
                if self.victim is None or self.chess_check or not domains[self.victim] & cells:
                    continue
                others = [d for p, d in domains.items() if p != self.victim]
                forced_in = sum(d <= cells for d in others)
                room = self.zones[zone]
                if forced_in > 1:
                    evidence = f"ya hay al menos dos personas en «{room}»"
                elif not any(d & cells for d in others):
                    evidence = f"nadie puede acompañar a {self.name(self.victim)} en «{room}»"
                else:
                    continue
                reason = f"la víctima debe estar con una sola persona y {evidence}"
                if self.restrict(domains, self.victim, domains[self.victim] - cells, reason):
                    yield explain(reason, self.possibilities(self.victim, domains[self.victim]))
            if sum(map(len, domains.values())) == before:
                return

    def build(self) -> list[SolutionStep]:
        domains = {p: self.free.copy() for p in self.people if p != self.evidence}
        steps = []
        for initial, person in self.people.items():
            direct = [c for c in person.clues or () if not isinstance(c, PersonClue)]
            if not direct:
                continue
            possible = {cell for cell in self.free if all(self.level.matches_position_clue(c, cell) for c in direct)}
            if self.restrict(domains, initial, possible):
                steps.append(SolutionStep(title=f"Pistas de {self.name(initial)}",
                                          text=f"{self.possibilities(initial, domains[initial])}.",
                                          person=initial, positions=self.confirmed(domains)))

        positions = self.confirmed(domains)
        pending: list[str] = []
        for deduction in self.propagate(domains):
            confirmed = self.confirmed(domains)
            if confirmed == positions:
                pending.append(deduction)
                continue
            if len(positions) == self.level.size - 1:
                last, = confirmed.keys() - positions.keys()
                row, column = divmod(confirmed[last], self.level.size)
                deduction = explain(
                    f"solo quedan libres la fila {row + 1} y la columna {ascii_uppercase[column]}",
                    f"{self.name(last)} debe estar en {coordinates((row, column))}",
                )
                pending = []
            steps.append(SolutionStep(title="Cruza las pistas", text=deduction, details=pending,
                                      positions=confirmed))
            positions = confirmed
            pending = []
        unresolved = [self.people[initial].name for initial, cells in domains.items() if len(cells) != 1]
        if unresolved:
            raise ValueError(f"{self.level.id}: faltan deducciones directas para ubicar a {', '.join(unresolved)}.")

        result = {p: next(iter(cells)) for p, cells in domains.items()}
        if self.evidence:
            row, = set(range(self.level.size)) - {r for r, _ in result.values()}
            column, = set(range(self.level.size)) - {c for _, c in result.values()}
            if (row, column) not in self.free:
                raise ValueError(f"{self.level.id}: el último hueco no admite la ficha Pista.")
            result[self.evidence] = (row, column)
            positions = {p: r * self.level.size + c for p, (r, c) in result.items()}
            steps.append(SolutionStep(
                title="Coloca la ficha Pista",
                text=f"La fila {row + 1} y la columna {ascii_uppercase[column]} dejan libre {coordinates((row, column))}.",
                positions=positions,
            ))
        if {p: y * self.level.size + x for p, (y, x) in result.items()} != self.level.solution:
            raise ValueError(f"{self.level.id}: el recorrido deduce una solución distinta de la guardada.")
        if self.level.is_case_scene:
            return steps
        if self.chess_check:
            companion = self.level.victim_companions()[0].initial
            steps.append(SolutionStep(
                title="Resuelve el caso",
                text=explain(
                    f"{self.name(companion)} era la única pieza rival que amenazaba en jaque a {self.name(self.victim)}",
                    f"{self.name(companion)} es culpable",
                ),
                positions=self.confirmed(domains),
            ))
            return steps
        y, x = result[self.victim]
        zone = self.level.room_map[y][x]
        companion, = (p for p, (r, c) in result.items() if p != self.victim and self.level.room_map[r][c] == zone)
        steps.append(SolutionStep(
            title="Resuelve el caso",
            text=explain(
                f"{self.name(companion)} era la única persona con {self.name(self.victim)} en «{self.zones[zone]}»",
                f"{self.name(companion)} es culpable",
            ),
            positions=self.confirmed(domains),
        ))
        return steps


def build_walkthrough(level: Level) -> list[SolutionStep]:
    try:
        return Walkthrough(level).build()
    except Contradiction as error:
        raise ValueError(f"{level.id}: {error}") from error


if __name__ == "__main__":
    from .catalog import load_levels

    for case in load_levels().values():
        print(f"{case.id}: solución única verificada, {len(build_walkthrough(case))} tarjetas.")
