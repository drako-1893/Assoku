const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium, startApp, open, player } = require('./browser-support.cjs');

let app;
let browser;
let catalog;

before(async () => {
  app = await startApp();
  browser = await chromium.launch({ executablePath: process.env.ASSOKU_CHROME });
  catalog = await (await fetch(`${app.origin}/api/levels`)).json();
});

after(async () => {
  await browser?.close();
  await app?.close();
});

test('El catálogo conserva los enlaces numerados y acepta los enlaces permanentes', async () => {
  const reordered = await startApp({ module: 'tests.reordered_app:app' });
  const context = await player(browser);
  try {
    const page = await context.newPage();
    const [first, second] = catalog;
    await open(page, app.origin, '/levels');
    const link = await page.locator('.level-play').first().getAttribute('href');
    assert.equal(link, `/level/${first.order}/`);
    await open(page, reordered.origin, first.url);
    assert.equal(await page.locator('.case').getAttribute('data-level-id'), first.id);
    assert.match(await page.locator('#case-number').textContent(), new RegExp(`Nivel ${second.order}$`));
    await open(page, reordered.origin, link);
    assert.equal(await page.locator('.case').getAttribute('data-level-id'), second.id);
    assert.equal(new URL(page.url()).pathname, link);
    const css = await page.locator('link[rel="stylesheet"]').first().getAttribute('href');
    assert.match((await fetch(new URL(css, reordered.origin))).headers.get('cache-control'), /immutable/);
  } finally {
    await context.close();
    await reordered.close();
  }
});

test('El tutorial y los gestos originales permiten anotar, colocar y deshacer', async () => {
  const level = catalog[0];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await open(page, app.origin, level.url);
    await page.getByRole('button', { name: 'Cerrar tutorial' }).click();
    assert.deepEqual(await page.locator('.controls .tool:visible .tool-label').allTextContents(), ['Marca X', 'Borrar', 'Solución', 'Tutorial']);
    const cell = page.locator('#cells .cell:not(.is-obstacle)').first();
    await cell.tap();
    assert.match(await cell.getAttribute('aria-label'), /Anotaciones/);
    await page.locator('#undo').tap();
    assert.doesNotMatch(await cell.getAttribute('aria-label'), /Anotaciones/);
    const box = await cell.boundingBox();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.match(await cell.getAttribute('aria-label'), /en esta casilla/);
    await open(page, app.origin, level.url);
    assert.match(await cell.getAttribute('aria-label'), /en esta casilla/);
  } finally {
    await context.close();
  }
});

test('El consejo de objetos aparece una sola vez entre niveles con la misma etiqueta', async () => {
  const tag = 'objetos-por-color';
  const medium = catalog.filter(item => item.difficulty === 'medium');
  const [level, another] = medium;
  const station = catalog.find(item => item.id === 'la-estacion-en-espiral');
  assert.equal(station.release, '1.3.3');
  assert(level && another);
  assert.deepEqual(medium.filter(item => !item.tags.includes(tag)).map(item => item.id), []);
  assert(station.tags.includes(tag));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    const tip = page.locator('dialog[data-level-tag="objetos-por-color"]');
    await open(page, app.origin, level.url);
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    assert.equal(await tip.isVisible(), false);
    await page.getByRole('button', { name: 'Cerrar tutorial' }).click();
    await tip.waitFor({ state: 'visible' });
    const [textColor, outlineColor] = await tip.evaluate(dialog => [
      getComputedStyle(dialog.querySelector('.color-tip-example strong')).backgroundColor,
      getComputedStyle(dialog.querySelector('.color-tip-match'), '::after').borderTopColor,
    ]);
    assert.equal(textColor, outlineColor);
    await tip.getByRole('button', { name: 'Entendido' }).click();
    await tip.waitFor({ state: 'hidden' });
    await open(page, app.origin, level.url);
    assert.equal(await tip.isVisible(), false);

    await open(page, app.origin, another.url);
    assert.equal(await tip.isVisible(), false);
    await open(page, app.origin, station.url);
    assert.equal(await tip.isVisible(), false);
  } finally {
    await context.close();
  }
});

test('El plano irregular conserva sus huecos y las coordenadas de las fichas', async () => {
  const level = catalog.find(item => item.id === 'la-estacion-en-espiral');
  const { room_map: rooms, scenery, participants, solution } = require(`../levels/clasico/${level.id}.json`);
  const activeCells = rooms.join('').replaceAll('-', '').length;
  const context = await player(browser);
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/levels');
    const card = page.locator(`.level-card[data-level-id="${level.id}"]`);
    assert.equal(await card.locator('.level-difficulty').textContent(), 'Fácil');
    assert.equal(level.type, 'clasico');
    await context.addInitScript(({ id, size }) => {
      if (sessionStorage.getItem('test-irregular-seeded')) return;
      sessionStorage.setItem('test-irregular-seeded', '1');
      localStorage.setItem(`archivo-nocturno:draft:guest:${id}`, JSON.stringify({
        size, positions: [['A', 19], ['D', 3]], notes: [[26, ['A']]], crosses: [24],
      }));
    }, level);
    await open(page, app.origin, level.url);
    await page.getByRole('button', { name: 'Entendido' }).click();
    const cells = page.locator('#cells .cell');
    const cellAt = (row, column) => page.locator(`#cells .cell[aria-label^="Fila ${row}, columna ${column}."]`);
    assert.equal(await cells.count(), activeCells);
    const placedAssets = new Set(await cells.evaluateAll(elements =>
      elements.flatMap(cell => cell.dataset.scenery ? [cell.dataset.scenery] : [])));
    assert.deepEqual(placedAssets, new Set(scenery.map(placement => placement.asset)));
    const floors = new Set(await cells.evaluateAll(elements => elements.map(cell => cell.dataset.floor)));
    assert.deepEqual(floors, new Set(['cubierta-orbital', 'pasarela-orbital', 'rejilla-tecnica']));
    const portraitLayers = await page.locator('#people .person').evaluateAll(cards => Object.fromEntries(cards.map(card => [
      card.querySelector('.person-name-text').textContent,
      [...card.querySelectorAll('.portrait .character-portrait use')].map(layer => layer.getAttribute('href')),
    ])));
    for (const { name, outfit, helmet } of participants) {
      assert.equal(portraitLayers[name].length, 4);
      assert.equal(portraitLayers[name][1], `#portrait-outfit-${outfit}`);
      assert.equal(portraitLayers[name].at(-1), `#portrait-helmet-${helmet}`);
    }
    assert.equal(await page.locator('.board-space[aria-hidden="true"]').count(), 1);
    assert.equal(await page.locator('.space-meteor').isVisible(), false);
    assert.equal(await cells.first().getAttribute('tabindex'), '0');
    assert.match(await cellAt(1, 'D').getAttribute('aria-label'), /Diana en esta casilla/);
    assert.equal(await cellAt(1, 'D').locator('.token use').last().getAttribute('href'), '#portrait-helmet-orbital-lila');
    assert.equal(await page.locator('#count').textContent(), '1 / 8');
    assert.equal(await cellAt(4, 'C').count(), 0);
    assert.equal(await page.locator('.board-clue-outlines rect').count(), 2);

    const from = cellAt(4, 'B');
    const end = cellAt(4, 'E');
    await from.press('ArrowRight');
    assert.equal(await end.evaluate(cell => cell === document.activeElement), true);
    await page.locator('#cross').click();
    const [first, last] = await Promise.all([from.boundingBox(), end.boundingBox()]);
    const y = first.y + first.height / 2;
    await page.mouse.move(first.x + first.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width / 2, y, { steps: 12 });
    await page.mouse.up();
    assert.match(await from.getAttribute('aria-label'), /X manual/);
    assert.match(await end.getAttribute('aria-label'), /X manual/);
    await page.locator('#undo').click();
    assert.doesNotMatch(await from.getAttribute('aria-label'), /X manual/);
    assert.doesNotMatch(await end.getAttribute('aria-label'), /X manual/);

    await page.getByRole('button', { name: 'Ver solución paso a paso' }).click();
    await page.locator('.walkthrough-card').waitFor({ state: 'visible' });
    const plan = page.locator('.walkthrough-plan');
    const planAt = (row, column) => plan.locator(':scope > span').nth(row * (level.size + 1) + column);
    assert.equal(await plan.locator('.walkthrough-cell').count(), activeCells);
    assert.equal(await planAt(3, 4).textContent(), '');
    assert.equal(await planAt(3, 2).textContent(), 'A');

    const check = positions => context.request.post(`${app.origin}/api/levels/${level.id}/check`, {
      data: { positions }, headers: { 'X-Game-Request': '1' },
    });
    assert.equal((await check({ ...solution, A: 19 })).status(), 422);
    assert.deepEqual((await (await check(solution)).json()).misplaced, []);
  } finally {
    await context.close();
  }
});

test('El consejo de reglas se muestra una sola vez y espera al consejo de objetos', async () => {
  const tag = 'reglas-del-caso';
  const withBoth = catalog.find(item => item.id === 'el-molde-extraviado');
  const withRules = catalog.find(item => item.id === 'copa-del-torneo');
  assert(withBoth.tags.includes(tag) && withRules.tags.includes(tag));
  const context = await player(browser, { viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    const rulesTip = page.locator('dialog[data-level-tag="reglas-del-caso"]');
    const objectTip = page.locator('dialog[data-level-tag="objetos-por-color"]');
    await open(page, app.origin, withBoth.url);
    await objectTip.waitFor({ state: 'visible' });
    assert.equal(await rulesTip.isVisible(), false);
    await objectTip.getByRole('button', { name: 'Entendido' }).click();
    await rulesTip.waitFor({ state: 'visible' });
    assert.match(await rulesTip.textContent(), /exactamente dos personas/);
    assert.equal(await rulesTip.locator('.token').count(), 2);
    await rulesTip.getByRole('button', { name: 'Entendido' }).click();
    await open(page, app.origin, withRules.url);
    assert.equal(await rulesTip.isVisible(), false);
    await open(page, app.origin, withBoth.url);
    assert.equal(await rulesTip.isVisible(), false);
    assert.equal(await objectTip.isVisible(), false);
  } finally {
    await context.close();
  }
});

test('En el tablero experto, el arrastre marca varias casillas y se deshace de una vez', async () => {
  const level = catalog.find(item => item.size === 16);
  const context = await player(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await open(page, app.origin, level.url);
    assert.deepEqual(await page.locator('.controls .tool:visible .tool-label').allTextContents(), ['Marca X', 'Borrar', 'Solución', 'Tutorial']);
    const cells = page.locator('#cells .cell');
    assert.equal(await cells.count(), 256);
    const start = await cells.evaluateAll(items => items.findIndex((item, index) =>
      index % 16 <= 13 && items.slice(index, index + 3).every(cell => !cell.classList.contains('is-obstacle'))));
    assert(start >= 0);
    const [from, end] = await Promise.all([cells.nth(start).boundingBox(), cells.nth(start + 2).boundingBox()]);
    const y = from.y + from.height / 2;
    const x = from.x + from.width / 2;
    const destination = end.x + end.width / 2;
    await page.locator('#cross').tap();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (x + destination) / 2, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: destination, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.equal(await page.locator('#cells .has-cross').count(), 3);
    await page.locator('#undo').tap();
    assert.equal(await page.locator('#cells .has-cross').count(), 0);
  } finally {
    await context.close();
  }
});

test('En escritorio se desplazan las tarjetas completas y las reglas quedan fijas', async () => {
  const level = catalog.find(item => item.id === 'el-convoy-de-las-tres');
  const context = await player(browser, { viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage();
    await open(page, app.origin, level.url);
    await page.locator('dialog[data-level-tag="reglas-del-caso"]').getByRole('button', { name: 'Entendido' }).click();
    const cards = page.locator('#people .person');
    await cards.first().waitFor();
    const overflowingCards = await cards.evaluateAll(items => items.flatMap(card => {
      const clues = card.querySelector('.clues');
      return clues.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom
        ? [card.querySelector('.person-name').textContent]
        : [];
    }));
    assert.deepEqual(overflowingCards, []);

    const people = page.locator('#people');
    const heading = page.locator('#people-title');
    const rules = page.locator('#case-rules');
    await rules.waitFor();
    const headingBefore = await heading.boundingBox();
    const rulesBefore = await rules.boundingBox();
    await people.hover();
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => document.querySelector('#people').scrollTop > 0);
    assert.deepEqual(await heading.boundingBox(), headingBefore);
    assert.deepEqual(await rules.boundingBox(), rulesBefore);
  } finally {
    await context.close();
  }
});

test('Volver a jugar conserva la confirmación original y reinicia el caso', async () => {
  const level = catalog[0];
  const context = await player(browser);
  try {
    await context.addInitScript(id => {
      if (sessionStorage.getItem('test-replay-seeded')) return;
      sessionStorage.setItem('test-replay-seeded', '1');
      localStorage.setItem('archivo-nocturno:completed:guest', JSON.stringify([id]));
    }, level.id);
    const page = await context.newPage();
    await open(page, app.origin, level.url);
    await page.locator('#replay-dialog').waitFor({ state: 'visible' });
    await page.locator('#replay-no').click();
    assert.equal(await page.locator('#cells .cell:disabled').count(), 36);
    await page.locator('#replay').click();
    await page.locator('#replay-yes').click();
    await page.locator('#replay-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#count').textContent(), '0 / 6');
    await open(page, app.origin, '/levels');
    assert.equal(await page.locator(`[data-level-id="${level.id}"] .level-play`).textContent(), 'Jugar');
  } finally {
    await context.close();
  }
});

test('Solución abre el recorrido y conserva la anotación al cerrarlo', async () => {
  const context = await player(browser);
  try {
    const page = await context.newPage();
    let requestedSolution = false;
    page.on('request', request => { if (request.url().endsWith('/walkthrough')) requestedSolution = true; });
    await open(page, app.origin, catalog[0].url);
    const cell = page.locator('#cells .cell:not(.is-obstacle)').first();
    await cell.press('Enter');
    const saved = await cell.getAttribute('aria-label');
    assert.equal(requestedSolution, false);
    await page.getByRole('button', { name: 'Ver solución paso a paso' }).click();
    await page.locator('.walkthrough-card').waitFor({ state: 'visible' });
    assert.equal(requestedSolution, true);
    await page.locator('#walkthrough-dialog').getByRole('button', { name: 'Cerrar', exact: true }).click();
    assert.equal(await cell.getAttribute('aria-label'), saved);
  } finally {
    await context.close();
  }
});

test('El catálogo original de Recursos abre para un administrador', async () => {
  const accounts = await startApp({ guestOnly: false });
  const context = await player(browser);
  try {
    const login = await context.request.post(`${accounts.origin}/api/auth/login`, {
      data: { username: 'admin', password: 'temporary-test-only-passphrase' },
      headers: { 'X-Game-Request': '1' },
    });
    assert.equal(login.status(), 200);
    const page = await context.newPage();
    await open(page, accounts.origin, '/resources');
    await page.locator('#character-combinations svg.character-portrait').nth(511).waitFor();
    assert.equal(await page.locator('#character-combinations svg.character-portrait').count(), 512);
    assert.match(await page.getByRole('link', { name: 'Mesa modular' }).getAttribute('href'), /mesa\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Casco orbital con visor cian' }).getAttribute('href'), /helmet-orbital-cian\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Traje orbital de ciencias' }).getAttribute('href'), /outfit-orbital-ciencias\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Paneles de aleación' }).getAttribute('href'), /suelo-aleacion-orbital\.svg$/);
  } finally {
    await context.close();
    await accounts.close();
  }
});
