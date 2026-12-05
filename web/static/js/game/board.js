import { applyFloor, makeScenery, modularOutline, sceneryTile } from "../shared/scenery.js";
import { columnLabel, objects } from "./presentation.js";

const water = { name: "Agua", role: "obstacle" };
const svgNamespace = "http://www.w3.org/2000/svg";
const roomPair = (first, second) => first < second ? first + second : second + first;

function appendBoundaryEdges(edges, map, tile, x, y) {
  if (map[y - 1]?.[x] !== tile) edges.push(`M${x} ${y}h1`);
  if (map[y + 1]?.[x] !== tile) edges.push(`M${x} ${y + 1}h1`);
  if (map[y][x - 1] !== tile) edges.push(`M${x} ${y}v1`);
  if (map[y][x + 1] !== tile) edges.push(`M${x + 1} ${y}v1`);
}

export function cellsBetween(start, end, size) {
  let x = start % size;
  let y = Math.floor(start / size);
  const endX = end % size;
  const endY = Math.floor(end / size);
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const stepX = Math.sign(endX - x);
  const stepY = Math.sign(endY - y);
  let error = dx + dy;
  const cells = [];
  while (true) {
    cells.push(y * size + x);
    if (x === endX && y === endY) return cells;
    const step = 2 * error;
    if (step >= dy) {
      error += dy;
      x += stepX;
    }
    if (step <= dx) {
      error += dx;
      y += stepY;
    }
  }
}

export function mountBoard(level) {
  const { size } = level;
  const architecture = new Map((level.architecture ?? []).map(({ row, column, side, kind }) =>
    [`${(row - 1) * size + column - 1}:${side}`, kind]
  ));
  const roomBoundaries = new Map((level.boundaries ?? []).map(({ rooms: [first, second], kind }) =>
    [roomPair(first, second), kind]
  ));
  const rooms = new Map(level.rooms.map(room => [room.id, room]));
  const boardShape = level.room_map.map(row => row.replaceAll(/[A-Z]/g, "."));
  const irregular = boardShape.some(row => row.includes("-"));
  const placements = (level.scenery ?? []).map(({ asset, column, row, shape }) => [asset, column - 1, row - 1, shape]);
  const sceneryTiles = makeScenery(placements, size, size);
  const layout = level.tiles.flatMap((row, y) => Array.from(row).flatMap((symbol, x) => {
    if (sceneryTiles.has(y * size + x)) return [];
    const room = rooms.get(level.room_map[y][x]);
    const id = symbol === "#" ? room.obstacle_asset : symbol === "A" ? room.rug_asset : objects[symbol]?.id;
    return id ? [[id, x, y]] : [];
  }));
  for (const [index, tile] of makeScenery(layout, size, size)) sceneryTiles.set(index, tile);
  const sceneryPlacements = [...sceneryTiles].filter(([, tile]) => tile.first);

  const board = document.querySelector("#cells");
  const boardViewport = document.querySelector(".board-viewport");
  const cellButtons = [];
  const roomCells = new Map(level.rooms.map(room => [room.id, []]));

  boardViewport.classList.toggle("train-board", level.theme === "train");
  boardViewport.classList.toggle("plane-board", level.theme === "plane");
  boardViewport.classList.toggle("chess-board", level.theme === "chess");
  if (level.theme === "space") {
    const sky = document.createElement("div");
    sky.className = "board-space space-texture";
    sky.setAttribute("aria-hidden", "true");
    for (const object of ["meteor", "asteroid"]) {
      const flight = document.createElement("span");
      flight.className = `space-flight space-${object}`;
      sky.append(flight);
    }
    boardViewport.parentElement.classList.add("space-board");
    boardViewport.before(sky);
  }

  function rowOf(index) {
    return Math.floor(index / size);
  }

  function columnOf(index) {
    return index % size;
  }

  function roomOf(index) {
    return rooms.get(level.room_map[rowOf(index)][columnOf(index)]);
  }

  function sceneryAt(index) {
    const asset = sceneryTiles.get(index)?.asset;
    if (asset) return asset;
    if (level.tiles[rowOf(index)][columnOf(index)] === "~") return water;
  }

  const layoutElement = document.querySelector(".board-layout");
  layoutElement.style.setProperty("--board-size", size);
  layoutElement.classList.toggle("large-board", size > 8);
  const boardElement = board.parentElement;
  boardElement.classList.toggle("is-irregular", irregular);
  boardElement.setAttribute("aria-label", `Tablero${irregular ? " irregular" : ""} de ${size} filas y ${size} columnas`);
  for (const axis of document.querySelectorAll(".column-labels, .row-labels")) {
    const column = axis.classList.contains("column-labels");
    for (let number = 1; number <= size; number++) {
      const label = document.createElement("span");
      label.textContent = column ? columnLabel(number - 1) : number;
      axis.append(label);
    }
  }
  const roomLabels = document.querySelector("#room-labels");
  for (const room of level.theme === "chess" && level.rooms.length === 1 ? [] : level.rooms) {
    const roomRun = new RegExp(room.id + "+", "g");
    const row = level.room_map.findLastIndex(line => line.includes(room.id));
    const runs = [...level.room_map[row].matchAll(roomRun)];
    const bottom = runs.reduce((widest, run) => run[0].length > widest[0].length ? run : widest);
    const boardLabel = document.createElement("span");
    boardLabel.className = "room-label";
    boardLabel.textContent = room.name;
    boardLabel.style.setProperty("--label-color", room.color);
    let widest = bottom;
    let widestRow = row;
    for (const [index, line] of level.room_map.entries()) {
      for (const run of line.matchAll(roomRun)) {
        if (run[0].length > widest[0].length || (run[0].length === widest[0].length && index > widestRow)) {
          widest = run;
          widestRow = index;
        }
      }
    }
    const useWiderRun = bottom[0].length === 1 && room.name.length > 5;
    const normalRun = useWiderRun ? widest : bottom;
    boardLabel.style.setProperty("--label-row", (useWiderRun ? widestRow : row) + 1);
    boardLabel.style.setProperty("--label-column", `${normalRun.index + 1} / span ${normalRun[0].length}`);
    if (room.room_type) {
      boardLabel.dataset.roomType = room.room_type;
      boardLabel.style.setProperty("--label-compact-row", widestRow + 1);
      boardLabel.style.setProperty("--label-compact-column", `${widest.index + 1} / span ${widest[0].length}`);
    }
    roomLabels.append(boardLabel);
  }

  const boundaries = document.createElement("div");
  boundaries.className = "board-boundaries";
  boundaries.setAttribute("aria-hidden", "true");
  const horizontalEnds = new Set();
  const verticalEnds = new Set();
  const roomEdges = new Map(level.rooms.map(room => [room.id, []]));
  const waterEdges = [];
  const perimeterEdges = [];

  function placeBoundary(className, row, column) {
    const boundary = document.createElement("span");
    boundary.className = className;
    boundary.style.gridArea = `${row} / ${column}`;
    boundaries.append(boundary);
    return boundary;
  }

  function boundaryKind(index, side, room, neighbor) {
    return architecture.get(`${index}:${side}`) ?? roomBoundaries.get(roomPair(room.id, neighbor.id)) ?? "wall";
  }

  for (let index = 0; index < size ** 2; index++) {
    const room = roomOf(index);
    if (!room) continue;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cell";
    applyFloor(cell, room.floor, room.color);
    cell.dataset.room = room.id;
    const y = rowOf(index);
    const x = columnOf(index);
    if (room.floor === "damero-ajedrez") cell.dataset.checker = (y + x) % 2 ? "dark" : "light";
    const row = y + 1;
    const column = x + 1;
    if (irregular) {
      cell.style.gridArea = `${row} / ${column}`;
      appendBoundaryEdges(perimeterEdges, boardShape, ".", x, y);
    }
    appendBoundaryEdges(roomEdges.get(room.id), level.room_map, room.id, x, y);
    const east = column < size ? roomOf(index + 1) : undefined;
    const south = row < size ? roomOf(index + size) : undefined;
    if (east && east !== room) {
      const edge = placeBoundary("board-edge board-edge-east", row, column);
      edge.dataset.kind = boundaryKind(index, "east", room, east);
      if (edge.dataset.kind !== "line" && edge.dataset.kind !== "rim") {
        verticalEnds.add(`${row - 1}/${column}`);
        verticalEnds.add(`${row}/${column}`);
      }
    }
    if (south && south !== room) {
      const edge = placeBoundary("board-edge board-edge-south", row, column);
      edge.dataset.kind = boundaryKind(index, "south", room, south);
      if (edge.dataset.kind !== "line" && edge.dataset.kind !== "rim") {
        horizontalEnds.add(`${row}/${column - 1}`);
        horizontalEnds.add(`${row}/${column}`);
      }
    }
    cell.tabIndex = cellButtons.length === 0 ? 0 : -1;
    const tile = sceneryTiles.get(index);
    const terrain = sceneryAt(index);
    cell.title = terrain ? `${room.name} · ${terrain.name}` : room.name;
    if (terrain?.id) cell.dataset.scenery = terrain.id;
    if (level.tiles[y][x] === "~") {
      appendBoundaryEdges(waterEdges, level.tiles, "~", x, y);
      const surface = document.createElement("span");
      surface.className = "water-surface";
      applyFloor(surface, "agua");
      if (level.tiles[y][x + 1] === "~") cell.classList.add("water-joins-east");
      if (level.tiles[y + 1]?.[x] === "~") cell.classList.add("water-joins-south");
      surface.setAttribute("aria-hidden", "true");
      cell.append(surface);
    }
    if (tile) {
      const art = sceneryTile(tile);
      art.classList.add("cell-object");
      cell.append(art);
    }
    const tokens = document.createElement("span");
    tokens.className = "tokens";
    tokens.setAttribute("aria-hidden", "true");
    cell.append(tokens);
    cellButtons[index] = cell;
    roomCells.get(room.id).push(cell);
    board.append(cell);
  }
  for (const vertex of horizontalEnds) {
    if (!verticalEnds.has(vertex)) continue;
    const [row, column] = vertex.split("/");
    placeBoundary("board-edge-junction", row, column);
  }
  board.after(boundaries);

  const outlines = document.createElementNS(svgNamespace, "svg");
  outlines.classList.add("board-outlines");
  outlines.setAttribute("aria-hidden", "true");
  outlines.setAttribute("viewBox", `0 0 ${size} ${size}`);
  outlines.setAttribute("preserveAspectRatio", "none");
  boundaries.after(outlines);
  if (irregular) {
    const perimeter = document.createElementNS(svgNamespace, "path");
    perimeter.classList.add("board-perimeter");
    perimeter.setAttribute("d", perimeterEdges.join(" "));
    outlines.append(perimeter);
  }
  const clueBorders = document.createElementNS(svgNamespace, "g");
  clueBorders.classList.add("board-clue-borders");
  const clueOutlines = document.createElementNS(svgNamespace, "g");
  clueOutlines.classList.add("board-clue-outlines");
  outlines.append(clueBorders, clueOutlines);

  function addClueOutline(color, shape, attributes) {
    const outline = document.createElementNS(svgNamespace, shape);
    for (const [name, value] of Object.entries(attributes)) outline.setAttribute(name, value);
    clueBorders.append(outline.cloneNode());
    outline.style.setProperty("--clue-color", color);
    clueOutlines.append(outline);
    return outline;
  }

  let highlightedRoom;
  function highlightRoom(id) {
    if (id === highlightedRoom) return;
    for (const cell of roomCells.get(highlightedRoom) ?? []) cell.classList.remove("room-highlight");
    for (const cell of roomCells.get(id) ?? []) cell.classList.add("room-highlight");
    highlightedRoom = id;
  }
  board.addEventListener("pointerover", event => {
    if (event.pointerType === "mouse") highlightRoom(event.target.closest(".cell")?.dataset.room);
  });
  board.addEventListener("pointerleave", () => highlightRoom());

  const rowLabels = document.querySelector(".row-labels").children;
  const columnLabels = document.querySelector(".column-labels").children;
  let activeClues = null;

  function highlightObject(clue, color, outlinedPlacements) {
    if (clue.object === "~") {
      if (waterEdges.length) addClueOutline(color, "path", { d: waterEdges.join(" ") });
      return;
    }
    for (const [index, tile] of sceneryPlacements) {
      const row = rowOf(index);
      const column = columnOf(index);
      const matches = clue.asset ? tile.sourceId === clue.asset : level.tiles[row][column] === clue.object;
      if (!matches) continue;
      const inset = outlinedPlacements.has(index) ? 0.23 : 0.14;
      outlinedPlacements.add(index);
      const outline = addClueOutline(color, "path", {
        d: modularOutline(tile.shape, inset, 1),
        transform: `translate(${column - tile.x} ${row - tile.y})`,
      });
      outline.classList.add("clue-object-outline");
    }
  }

  function highlightClues(clues) {
    if (clues === activeClues) return;
    activeClues = clues;
    for (const label of [...rowLabels, ...columnLabels]) {
      label.classList.remove("clue-axis");
      label.style.removeProperty("--clue-color");
    }
    clueBorders.replaceChildren();
    clueOutlines.replaceChildren();
    const outlinedPlacements = new Set();
    // Inset the axis outlines so room edges remain visible where they coincide.
    const inset = 0.08;
    const band = 1 - 2 * inset;
    for (const { clue, color } of clues?.values() ?? []) {
      switch (clue.kind) {
        case "row":
        case "column": {
          const row = clue.kind === "row";
          const index = clue.number - 1;
          const label = (row ? rowLabels : columnLabels)[index];
          label.style.setProperty("--clue-color", color);
          label.classList.add("clue-axis");
          const line = row ? boardShape[index] : boardShape.map(cells => cells[index]).join("");
          for (const run of line.matchAll(/\.+/g)) {
            const start = run.index + inset;
            const span = run[0].length - 2 * inset;
            const attributes = row
              ? { x: start, y: index + inset, width: span, height: band }
              : { x: index + inset, y: start, width: band, height: span };
            addClueOutline(color, "rect", { ...attributes, rx: 0.12 });
          }
          break;
        }
        case "room":
        case "room_type":
          for (const room of level.theme === "chess" && level.rooms.length === 1 ? [] : level.rooms) {
            const matches = clue.kind === "room" ? room.id === clue.room : room.room_type === clue.room_type;
            if (matches) addClueOutline(color, "path", { d: roomEdges.get(room.id).join(" ") });
          }
          break;
        case "on":
        case "next_to":
          highlightObject(clue, color, outlinedPlacements);
          break;
      }
    }
  }

  return { rooms, boardViewport, cellButtons, rowOf, columnOf, roomOf, sceneryAt, highlightClues };
}
