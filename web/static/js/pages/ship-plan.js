const width = 1000;
const height = 460;
const outline = `
    M 43 116 C 70 57 143 46 254 34 C 412 17 586 25 687 44
    C 815 68 901 142 974 230 C 901 318 815 392 687 416
    C 586 435 412 443 254 426 C 143 414 70 403 43 344
    C 20 293 20 167 43 116 Z`;
const innerDeck = new DOMMatrix([0.972, 0, 0, 0.926, 14, 17.02]);

function deckClip() {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", outline);
  const length = path.getTotalLength();
  const points = Array.from({ length: 160 }, (_, index) => {
    const { x, y } = innerDeck.transformPoint(path.getPointAtLength(length * index / 160));
    return `${(x * 100 / width).toFixed(3)}% ${(y * 100 / height).toFixed(3)}%`;
  });
  return `polygon(${points.join(",")})`;
}

function deckTracks(count, leading, trailing) {
  const size = (100 - leading - trailing) / count;
  let start = 0;
  return Array.from({ length: count }, (_, index) => {
    const before = index === 0 ? leading : 0;
    const after = index === count - 1 ? trailing : 0;
    const span = size + before + after;
    const track = { start, span, before: before * 100 / span, after: after * 100 / span };
    start += span;
    return track;
  });
}

function sectorCenter(paint, shape, column, row) {
  let xSum = 0;
  let ySum = 0;
  let count = 0;
  for (let y = 2.5; y < 100; y += 5) {
    for (let x = 2.5; x < 100; x += 5) {
      const shipX = (column.start + x * column.span / 100) * width / 100;
      const shipY = (row.start + y * row.span / 100) * height / 100;
      if (paint.isPointInPath(shape, shipX, shipY)) {
        xSum += x;
        ySum += y;
        count++;
      }
    }
  }
  return [count ? xSum / count : 50, count ? ySum / count : 50];
}

function paintPlanking(paint) {
  const colors = ["#8b6443", "#835a3b", "#926a44", "#7a543a", "#896243"];
  for (let row = 0; row < 36; row++) {
    const y = 27 + row * 12;
    paint.fillStyle = colors[row % colors.length];
    paint.fillRect(20, y, 960, 12);
    paint.fillStyle = "#422c2582";
    paint.fillRect(20, y + 11, 960, 1);
    for (let x = 40 + row % 5 * 39; x < 965; x += 230) {
      paint.fillRect(x, y, 1, 11);
      paint.fillStyle = "#c0925e56";
      paint.fillRect(x + 18, y + 3, 71 + row % 4 * 12, 1);
      paint.fillStyle = "#422c2582";
    }
  }
  const shade = paint.createLinearGradient(0, 37, 0, 435);
  shade.addColorStop(0, "#26212e8c");
  shade.addColorStop(.38, "#f5c27d16");
  shade.addColorStop(.7, "#1c253c18");
  shade.addColorStop(1, "#1a263ba3");
  paint.fillStyle = shade;
  paint.fillRect(20, 27, 960, 432);
}

function paintCapstan(paint, x, y) {
  paint.beginPath();
  paint.arc(x, y, 9, 0, Math.PI * 2);
  paint.fillStyle = "#263a46";
  paint.fill();
  paint.strokeStyle = "#e2be80";
  paint.lineWidth = 1.8;
  paint.stroke();
  paint.beginPath();
  paint.arc(x, y, 3, 0, Math.PI * 2);
  paint.fillStyle = "#e2be80";
  paint.fill();
}

export function drawShipPlan(columns, rows) {
  const canvas = document.createElement("canvas");
  canvas.className = "ship-hull";
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.setAttribute("aria-hidden", "true");
  const paint = canvas.getContext("2d");
  const hull = new Path2D(outline);
  paint.scale(2, 2);

  paint.shadowColor = "#020f17b8";
  paint.shadowBlur = 24;
  paint.shadowOffsetY = 10;
  paint.fillStyle = "#101e2b";
  paint.fill(hull);
  paint.shadowColor = "transparent";

  const rim = paint.createLinearGradient(0, 30, 0, 430);
  rim.addColorStop(0, "#f4d593");
  rim.addColorStop(0.48, "#917447");
  rim.addColorStop(1, "#c0a273");
  paint.strokeStyle = rim;
  paint.lineWidth = 5;
  paint.stroke(hull);

  paint.save();
  paint.transform(innerDeck.a, innerDeck.b, innerDeck.c, innerDeck.d, innerDeck.e, innerDeck.f);
  paint.fillStyle = "#735139";
  paint.fill(hull);
  paint.clip(hull);
  paintPlanking(paint);
  paint.lineWidth = 7;
  paint.strokeStyle = "#453830";
  paint.stroke(hull);
  paint.lineWidth = 2;
  paint.strokeStyle = "#e5bd7c";
  paint.stroke(hull);
  paint.restore();

  // Two short runs of deck fittings mark the stern and the prow outside the board cells.
  paint.fillStyle = "#dbbb81";
  for (const [x, y] of [[43, 201], [43, 259], [918, 208], [918, 252]]) {
    paint.beginPath();
    paint.arc(x, y, 3, 0, Math.PI * 2);
    paint.fill();
  }
  paintCapstan(paint, 48, 230);
  paintCapstan(paint, 921, 230);
  paint.resetTransform();
  const deckShape = new Path2D();
  deckShape.addPath(hull, innerDeck);
  // Extend the outside sectors to the hull while keeping the previews on their original grid.
  const horizontal = deckTracks(columns, 6.5, 8);
  const vertical = deckTracks(rows, 12.2, 12.6);
  return {
    canvas,
    clipPath: deckClip(),
    columns: horizontal.map(track => `${track.span}%`).join(" "),
    rows: vertical.map(track => `${track.span}%`).join(" "),
    slots: vertical.flatMap(row => horizontal.map(column => ({
      marker: sectorCenter(paint, deckShape, column, row),
      inset: `${row.before}% ${column.after}% ${row.after}% ${column.before}%`,
    }))),
  };
}
