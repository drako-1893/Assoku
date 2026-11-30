import { draftKey, readDraft } from "../shared/drafts.js";
import { pageLoadingFinished } from "../shared/loading.js";
import { gameProgress } from "../shared/progress.js";
import { mountSession } from "../shared/session.js";
import { openTipDialog } from "../shared/tip-dialog.js";
import { drawShipPlan } from "./ship-plan.js";

const packages = document.querySelector("#case-packages");
const template = document.querySelector("#case-package-template");
const status = document.querySelector("#cases-status");
const introDialog = document.querySelector("#cases-intro-dialog");
let loadVersion = 0;

function showCasesIntro() {
  if (!introDialog) return;
  const openDialog = document.querySelector("dialog[open]");
  if (openDialog) {
    if (openDialog !== introDialog) {
      openDialog.addEventListener("close", showCasesIntro, { once: true });
    }
    return;
  }

  const player = gameProgress.username ? `account:${gameProgress.username}` : "guest";
  const key = `archivo-nocturno:cases-intro:${player}`;
  try {
    if (localStorage.getItem(key) === "1") return;
  } catch {
    // The intro is still available when browser storage is disabled.
  }

  openTipDialog(introDialog);
  try {
    localStorage.setItem(key, "1");
  } catch {
    // The player can dismiss the intro even when the preference cannot be saved.
  }
}

function sceneMap(scene, number, state) {
  const link = document.createElement("a");
  link.className = "map-sector";
  link.classList.toggle("is-solved", scene.solved);
  link.href = scene.url;
  link.setAttribute("aria-label", `Escena ${number}, ${scene.title}. ${state}`);
  link.style.setProperty("--scene-size", scene.size);

  const tiles = document.createElement("span");
  tiles.className = "map-tiles";
  tiles.setAttribute("aria-hidden", "true");
  for (const [row, rooms] of scene.room_map.entries()) {
    for (const [column, room] of [...rooms].entries()) {
      if (room === "-") continue;
      const tile = document.createElement("span");
      tile.className = "map-tile";
      tile.style.gridArea = `${row + 1} / ${column + 1}`;
      tile.style.setProperty("--room-color", scene.room_colors[room]);
      const symbol = scene.tiles[row][column];
      tile.classList.toggle("map-obstacle", symbol === "#");
      tile.classList.toggle("map-water", symbol === "~");
      for (const [side, neighbor] of [
        ["top", scene.room_map[row - 1]?.[column]], ["right", rooms[column + 1]],
        ["bottom", scene.room_map[row + 1]?.[column]], ["left", rooms[column - 1]],
      ]) {
        if (neighbor !== room) tile.classList.add(`map-edge-${side}`);
      }
      tiles.append(tile);
    }
  }

  const label = document.createElement("span");
  label.className = "map-label";
  label.setAttribute("aria-hidden", "true");
  const index = document.createElement("span");
  index.className = "scene-index";
  index.textContent = number;
  const name = document.createElement("span");
  name.className = "map-scene-name";
  name.textContent = scene.title;
  label.append(index, name);
  link.append(tiles, label);
  return link;
}

function lockedMapSector(number) {
  const sector = document.createElement("div");
  sector.className = "map-sector is-locked";
  const hatch = document.createElement("button");
  hatch.type = "button";
  hatch.className = "map-hatch";
  hatch.setAttribute("aria-disabled", "true");
  hatch.setAttribute("aria-label", `Escena ${number}, bloqueada. Resuelve la escena ${number - 1} para abrirla.`);

  const lock = document.createElement("span");
  lock.className = "scene-lock";
  lock.setAttribute("aria-hidden", "true");
  hatch.append(lock);
  sector.append(hatch);
  return sector;
}

function renderPackage(pack) {
  const article = template.content.firstElementChild.cloneNode(true);
  article.id = pack.id;
  const title = article.querySelector(".package-title");
  title.id = `${pack.id}-title`;
  title.textContent = pack.title;
  article.setAttribute("aria-labelledby", title.id);
  article.querySelector(".package-description").textContent = pack.description;
  const deck = article.querySelector(".map-deck");
  const sectors = deck.querySelector(".map-sectors");
  const isTrain = pack.map.shape === "train";
  const isPlane = pack.map.shape === "plane";
  deck.style.setProperty("--map-columns", pack.map.columns);
  deck.style.setProperty("--map-rows", pack.map.rows);
  if (isTrain || isPlane) {
    deck.classList.add(isPlane ? "map-plane" : "map-train");
    const track = document.createElement("div");
    track.className = isPlane ? "plane-scroll" : "train-scroll";
    track.tabIndex = 0;
    track.setAttribute("role", "region");
    track.setAttribute("aria-label", isPlane ? "Plano del avión" : "Plano del tren");
    deck.parentNode.classList.add(isPlane ? "package-plane" : "package-train");
    deck.before(track);
    track.append(deck);
  }
  const ship = pack.map.shape === "ship" ? drawShipPlan(pack.map.columns, pack.map.rows) : null;
  if (ship) {
    deck.classList.add("map-ship");
    deck.prepend(ship.canvas);
    sectors.style.clipPath = ship.clipPath;
    sectors.style.gridTemplateColumns = ship.columns;
    sectors.style.gridTemplateRows = ship.rows;
  }
  const list = article.querySelector(".package-scenes");
  let completed = 0;
  let started = false;
  const total = pack.map.columns * pack.map.rows;
  for (let index = 0; index < total; index++) {
    const scene = pack.scenes[index];
    const number = index + 1;
    let state = "Bloqueada";
    if (scene) {
      const draft = readDraft(draftKey(gameProgress.username, scene.id));
      const playing = draft?.size === scene.size && [draft.positions, draft.notes, draft.crosses]
        .some(entries => Array.isArray(entries) && entries.length > 0);
      if (scene.solved) completed++;
      started ||= scene.solved || playing;
      state = scene.solved ? "Resuelta" : playing ? "En curso" : "Disponible";
    }
    const sector = scene ? sceneMap(scene, number, state) : lockedMapSector(number);
    const slot = pack.map.slots[index];
    sector.style.gridRow = isTrain || isPlane ? 2 : Math.floor(slot / pack.map.columns) + 1;
    const column = slot % pack.map.columns;
    sector.style.gridColumn = isTrain ? column + 2 + Math.floor(column / 2) : isPlane ? column * 2 + 2 : column + 1;
    if (ship) {
      const { marker: [x, y], inset } = ship.slots[slot];
      sector.style.setProperty("--marker-x", `${x}%`);
      sector.style.setProperty("--marker-y", `${y}%`);
      sector.style.setProperty("--preview-inset", inset);
    }
    sectors.append(sector);
    list.append(sceneEntry(number, scene, state));
  }
  const progress = article.querySelector(".package-progress");
  progress.textContent = completed === 1 ? "1 escena resuelta" : `${completed} escenas resueltas`;
  progress.hidden = !completed;
  const play = article.querySelector(".package-play");
  play.href = pack.scenes.at(-1).url;
  play.textContent = completed === pack.scenes.length ? "Ver escena final" : started ? "Continuar caso" : "Iniciar caso";
  return article;
}

function sceneEntry(number, scene, state) {
  const item = document.createElement("li");
  const entry = document.createElement(scene ? "a" : "div");
  entry.className = "scene-entry";
  if (scene) {
    entry.href = scene.url;
    entry.classList.toggle("is-solved", scene.solved);
  } else {
    entry.classList.add("is-locked");
    entry.setAttribute("aria-disabled", "true");
  }
  const label = document.createElement("span");
  label.className = scene ? "scene-index" : "scene-lock";
  if (scene) label.textContent = number;
  else label.setAttribute("aria-hidden", "true");
  const name = document.createElement("span");
  name.className = "scene-name";
  name.textContent = scene?.title ?? `Escena ${number}`;
  const status = document.createElement("span");
  status.className = "scene-status";
  status.textContent = state;
  entry.append(label, name, status);
  item.append(entry);
  return item;
}

async function loadCases() {
  const version = ++loadVersion;
  try {
    const response = await fetch("/api/cases", { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Error al cargar los casos.");
    const data = await response.json();
    if (version !== loadVersion) return;
    packages.replaceChildren(...data.map(renderPackage));
    status.hidden = data.length > 0;
    status.textContent = "Todavía no hay casos disponibles.";
  } catch {
    if (version !== loadVersion) return;
    packages.replaceChildren();
    status.hidden = false;
    status.textContent = "No se pudieron cargar los casos. Recarga la página para volver a intentarlo.";
  }
}

const welcomeFinished = mountSession();
await gameProgress.ready;
document.addEventListener("gameprogress", () => {
  void loadCases();
  void welcomeFinished.then(showCasesIntro);
});
await loadCases();
void welcomeFinished.then(showCasesIntro);
if (location.hash) {
  void pageLoadingFinished.then(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
}
