const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium, startApp, open, player } = require('./browser-support.cjs');

let app;
let browser;
let catalog;

before(async () => {
  app = await startApp({ env: { GAME_DEV_MODE: '' } });
  browser = await chromium.launch({ executablePath: process.env.ASSOKU_CHROME });
  catalog = await (await fetch(`${app.origin}/api/levels`)).json();
});

after(async () => {
  await browser?.close();
  await app?.close();
});

test('El Cobre conserva su plano cenital y revela el asesinato al cerrar la sexta escena', async () => {
  const pack = require('../cases/la-ultima-parada-del-cobre.json');
  const levels = pack.sequence.map(id => require(`../levels/caso/${id}.json`));
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const context = await player(browser, { viewport, hasTouch: viewport.width < 600 });
    try {
      const page = await context.newPage();
      const train = page.locator(`#${pack.id}`);
      const map = train.getByRole('region', { name: 'Plano del tren' });
      const sectors = map.locator('.map-sector');
      const sectorPositions = () => sectors.evaluateAll(nodes => nodes.map(
        node => [node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight],
      ));
      await open(page, app.origin, '/cases');
      await page.locator('#cases-intro-dialog').getByRole('button', { name: 'Entendido' }).click();
      await train.getByRole('link', { name: 'Iniciar caso' }).waitFor();
      const positions = await sectorPositions();
      assert.equal(positions.length, 6);
      assert.equal(new Set(positions.map(([, y]) => y)).size, 1);
      for (const gap of [2, 4]) {
        const [left, , width] = positions[gap - 1];
        assert.ok(positions[gap][0] > left + width + 4);
      }
      assert.equal(await map.evaluate(node => node.scrollWidth > node.clientWidth), viewport.width < 600);
      assert.match(await map.locator('.map-train').evaluate(node => getComputedStyle(node).backgroundImage), /cobre-tren\.svg/);
      await map.scrollIntoViewIfNeeded();
      assert.deepEqual(await map.locator('.map-train').evaluate(node => {
        const rect = node.getBoundingClientRect();
        return [[23, 56], [55, 67], [319, 115]].map(([x, y]) => Boolean(document.elementFromPoint(
          rect.left + x * rect.width / 1000,
          rect.top + y * rect.height / 230,
        )?.closest('.map-sector')));
      }), [false, true, false]);
      const boardCell = cell => {
        const row = Math.floor(cell / 8) + 1;
        const column = 'ABCDEFGH'[cell % 8];
        return page.locator(`#cells button[aria-label^="Fila ${row}, columna ${column}."]`);
      };
      const place = async (person, cell) => {
        const name = page.locator('.person-name-text').and(page.getByText(person.name, { exact: true }));
        await page.locator('#people .person').filter({ has: name }).click();
        await boardCell(cell).press('Shift+Enter');
      };
      for (const [index, level] of levels.entries()) {
        assert.equal(await map.locator('a.map-sector').count(), index + 1);
        assert.equal(await sectors.locator('.map-hatch').count(), 5 - index);
        assert.deepEqual(await sectorPositions(), positions);
        const next = levels[index + 1];
        if (next) assert.equal((await context.request.get(`${app.origin}/api/levels/${next.id}`)).status(), 404);
        await train.locator('.package-play').click();
        await page.locator('.train-board').waitFor();
        const evidence = page.locator('#people .person.is-evidence');
        const evidenceCell = boardCell(level.solution[level.participants.find(person => person.is_evidence).initial]);
        const placeEvidence = async () => {
          await evidence.click();
          assert.equal(await evidence.getAttribute('aria-pressed'), 'true');
          assert.equal(await page.locator('#cells .token.is-evidence').count(), 0);
          assert.ok(await page.locator('#check').isDisabled());
          if (viewport.width < 600) await evidenceCell.tap();
          else await evidenceCell.click();
        };
        assert.ok(await evidence.isDisabled());
        assert.equal(await page.locator('#check-evidence').isVisible(), false);
        const people = level.participants.filter(person => !person.is_evidence);
        if (index === 0) {
          const [first, second, ...others] = people;
          await place(first, level.solution[second.initial]);
          await place(second, level.solution[first.initial]);
          for (const person of others) await place(person, level.solution[person.initial]);
          await placeEvidence();
          await page.locator('#check').click();
          await page.getByRole('heading', { name: 'Revisa las posiciones' }).waitFor();
          assert.equal(await page.locator('#check-evidence').isVisible(), false);
          assert.equal((await context.request.get(`${app.origin}/api/levels/${next.id}`)).status(), 404);
          await page.getByRole('button', { name: 'Volver al tablero' }).click();
          for (let turn = 0; turn < 8; turn++) await page.locator('#undo').click();
        }
        for (const person of people) await place(person, level.solution[person.initial]);
        await placeEvidence();
        assert.equal(await evidenceCell.locator('.token.is-evidence').textContent(), '?');
        await page.locator('#check').click();
        await page.getByRole('heading', { name: next ? 'Pista recuperada' : 'Caso resuelto' }).waitFor();
        assert.equal(await page.locator('#check-evidence-title').textContent(), level.case_resolution.evidence.title);
        assert.equal(await page.locator('#feedback').textContent(), next ? 'Escena resuelta.' : 'Caso resuelto.');
        const art = page.locator('.check-evidence-art');
        assert.ok(await art.evaluate(node => node.decode().then(() => node.naturalWidth > 0)));
        assert.equal(await page.locator('#check-reveal').isVisible(), !next);
        if (next) {
          await page.locator('#check-next').waitFor();
          assert.equal(await page.locator('#check-next').getAttribute('href'), `/level/${next.id}/`);
        } else {
          assert.equal(await page.locator('#check-culprit figcaption strong').textContent(), 'Elías');
          assert.equal(await page.locator('#check-next').isVisible(), false);
        }
        await page.locator('#check-levels').click();
        await train.getByText(
          index === 0 ? '1 escena resuelta' : `${index + 1} escenas resueltas`,
          { exact: true },
        ).waitFor();
      }
    } finally {
      await context.close();
    }
  }
});

test('El Cóndor muestra el plano del avión y resuelve las tres escenas de cola a cabina', async () => {
  const pack = require('../cases/el-ultimo-vuelo-del-condor.json');
  const levels = pack.sequence.map(id => require(`../levels/caso/${id}.json`));
  const context = await player(browser, { viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    const plane = page.locator(`#${pack.id}`);
    const map = plane.getByRole('region', { name: 'Plano del avión' });
    const sectors = map.locator('.map-sector');
    await open(page, app.origin, '/cases');
    await page.locator('#cases-intro-dialog').getByRole('button', { name: 'Entendido' }).click();
    await plane.getByRole('link', { name: 'Iniciar caso' }).waitFor();
    assert.equal(await sectors.count(), 3);
    assert.match(await map.locator('.map-plane').evaluate(node => getComputedStyle(node).backgroundImage), /condor-avion\.svg/);
    const boardCell = cell => {
      const row = Math.floor(cell / 8) + 1;
      const column = 'ABCDEFGH'[cell % 8];
      return page.locator(`#cells button[aria-label^="Fila ${row}, columna ${column}."]`);
    };
    const place = async (person, cell) => {
      const name = page.locator('.person-name-text').and(page.getByText(person.name, { exact: true }));
      await page.locator('#people .person').filter({ has: name }).click();
      await boardCell(cell).press('Shift+Enter');
    };
    for (const [index, level] of levels.entries()) {
      assert.equal(await map.locator('a.map-sector').count(), index + 1);
      assert.equal(await sectors.locator('.map-hatch').count(), 2 - index);
      const next = levels[index + 1];
      if (next) assert.equal((await context.request.get(`${app.origin}/api/levels/${next.id}`)).status(), 404);
      await plane.locator('.package-play').click();
      await page.locator('.plane-board').waitFor();
      for (const person of level.participants.filter(item => !item.is_evidence)) {
        await place(person, level.solution[person.initial]);
      }
      const evidence = page.locator('#people .person.is-evidence');
      const evidenceCell = boardCell(level.solution[level.participants.find(person => person.is_evidence).initial]);
      await evidence.click();
      await evidenceCell.click();
      await page.locator('#check').click();
      await page.getByRole('heading', { name: next ? 'Pista recuperada' : 'Caso resuelto' }).waitFor();
      assert.equal(await page.locator('#check-evidence-title').textContent(), level.case_resolution.evidence.title);
      const art = page.locator('.check-evidence-art');
      assert.ok(await art.evaluate(node => node.decode().then(() => node.naturalWidth > 0)));
      if (!next) {
        assert.equal(await page.locator('#check-culprit figcaption strong').textContent(), 'Damián');
      }
      await page.locator('#check-levels').click();
      await plane.getByText(
        index === 0 ? '1 escena resuelta' : `${index + 1} escenas resueltas`,
        { exact: true },
      ).waitFor();
    }
  } finally {
    await context.close();
  }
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

test('El plano del Alción mantiene ocultas las escenas y las descubre en orden', async () => {
  const context = await player(browser);
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/levels');
    await page.getByRole('link', { name: 'Casos', exact: true }).click();
    const intro = page.locator('#cases-intro-dialog');
    await intro.waitFor({ state: 'visible' });
    const introButton = intro.getByRole('button', { name: 'Entendido' });
    assert.equal(await introButton.isDisabled(), true);
    assert.equal(await introButton.getAttribute('data-tip-loading'), '');
    await page.keyboard.press('Escape');
    assert.equal(await intro.isVisible(), true);
    assert.equal(await intro.getByRole('heading', { name: '¿Qué son los casos?' }).count(), 1);
    assert.deepEqual(
      await intro.locator('.cases-intro-flow').evaluate(flow => flow.getAnimations({ subtree: true }).map(animation => animation.animationName)),
      [],
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.deepEqual(
      await intro.locator('.cases-intro-flow').evaluate(flow => flow.getAnimations({ subtree: true }).map(animation => animation.animationName)),
      ['cases-intro-clue', 'cases-intro-arrow', 'cases-intro-unlock', 'cases-intro-arrow', 'cases-intro-culprit'],
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await intro.getByRole('button', { name: 'Entendido' }).click();
    await intro.waitFor({ state: 'hidden' });
    const pack = page.locator('#el-ultimo-turno-del-alcion');
    const start = pack.getByRole('link', { name: 'Iniciar caso' });
    await start.waitFor();
    assert.equal(await pack.locator('figcaption h2').textContent(), 'El Alción · El arma de la pasarela');
    assert.ok(await start.evaluate(link => link.previousElementSibling.matches('.package-map')
      && link.nextElementSibling.matches('.package-scenes') && link.clientWidth === link.parentElement.clientWidth));
    const deck = pack.locator('.map-ship');
    await deck.waitFor();
    assert.equal(await deck.locator('.map-sector').count(), 6);
    assert.equal(await deck.getByRole('link').count(), 1);
    assert.equal(await deck.locator('.map-hatch').count(), 5);
    const lockedHatch = deck.getByRole('button', { name: /^Escena 2, bloqueada/ });
    assert.ok(await lockedHatch.isDisabled());
    const clipPath = sectors => getComputedStyle(sectors).clipPath;
    const hullShape = await deck.locator('.map-sectors').evaluate(clipPath);
    assert.match(hullShape, /^polygon\(/);
    const sectorLayout = node => {
      const sector = node.closest('.map-sector');
      return [sector.offsetLeft, sector.offsetTop, sector.offsetWidth, sector.offsetHeight,
        sector.style.getPropertyValue('--marker-x'), sector.style.getPropertyValue('--marker-y')];
    };
    const lockedLayout = await lockedHatch.evaluate(sectorLayout);
    const fill = hatch => getComputedStyle(hatch).backgroundColor;
    const restingFill = await lockedHatch.evaluate(fill);
    await lockedHatch.locator('.scene-lock').hover();
    assert.notEqual(await lockedHatch.evaluate(fill), restingFill);
    assert.equal(await deck.locator('.map-tile').count(), 48);
    const sceneList = pack.locator('.package-scenes');
    assert.equal(await sceneList.locator('li').count(), 6);
    assert.equal(await sceneList.getByRole('link').count(), 1);
    assert.equal(await sceneList.locator('[aria-disabled="true"]').count(), 5);
    assert.equal(await sceneList.getByText('Escena 2', { exact: true }).count(), 1);
    assert.equal(await pack.getByText('Comedor', { exact: true }).count(), 0);
    const publicCase = (await (await context.request.get(`${app.origin}/api/cases`)).json())
      .find(item => item.id === 'el-ultimo-turno-del-alcion');
    assert.deepEqual(publicCase.scenes.map(scene => scene.id), ['alcion-popa']);
    const locked = await context.request.get(`${app.origin}/level/alcion-comedor/`, { maxRedirects: 0 });
    assert.equal(locked.headers().location, '/cases#el-ultimo-turno-del-alcion');
    for (const path of ['54', 'alcion-comedor', 'alcion-comedor/hint', 'alcion-comedor/walkthrough']) {
      assert.equal((await context.request.get(`${app.origin}/api/levels/${path}`)).status(), 404);
    }
    const first = deck.getByRole('link', { name: /Cubierta de popa/ });
    await first.click();
    await page.locator('#case-content').waitFor();
    assert.match(await page.locator('#case-number').textContent(), /Escena 1$/);
    assert.equal(await page.locator('#help-dialog .tutorial-step').count(), 4);
    assert.equal(await page.locator('#replay-next').getAttribute('href'), '');

    const level = require('../levels/caso/alcion-popa.json');
    const piece = page.locator('#people .person.is-evidence');
    assert.ok(await piece.isDisabled());
    assert.equal(await piece.locator('.person-name-text').textContent(), 'Pista');
    const publicBoard = await (await context.request.get(`${app.origin}/api/levels/${level.id}`)).json();
    const walkthrough = await (await context.request.get(`${app.origin}/api/levels/${level.id}/walkthrough`)).json();
    assert.equal(publicBoard.case_resolution, undefined);
    assert.doesNotMatch(JSON.stringify([publicBoard, walkthrough]), /Llave inglesa con sangre|supuesto accidente/i);
    const people = level.participants.filter(person => !person.is_evidence);
    const [firstPerson, secondPerson, ...others] = people;
    async function place(person, position = level.solution[person.initial]) {
      const name = page.locator('.person-name-text', { hasText: new RegExp(`^${person.name}$`) });
      await page.locator('#people .person').filter({ has: name }).click();
      const row = Math.floor(position / level.size) + 1;
      const column = 'ABCDEFGH'[position % level.size];
      await page.locator(`#cells button[aria-label^="Fila ${row}, columna ${column}."]`).press('Shift+Enter');
    }
    for (const person of others) await place(person);
    await place(firstPerson, level.solution[secondPerson.initial]);
    await place(secondPerson, level.solution[firstPerson.initial]);
    assert.equal(await page.locator('#count').textContent(), '7 / 8');
    assert.ok(await page.locator('#check').isDisabled());
    const finalIndex = level.solution[level.participants.find(person => person.is_evidence).initial];
    const tileAt = index => page.locator(
      `#cells button[aria-label^="Fila ${Math.floor(index / level.size) + 1}, columna ${'ABCDEFGH'[index % level.size]}."]`,
    );
    const lastTile = tileAt(finalIndex);
    await piece.click();
    assert.equal(await page.locator('#count').textContent(), '7 / 8');
    await lastTile.press('Shift+Enter');
    assert.equal(await lastTile.locator('.token.is-evidence').count(), 0);
    await lastTile.click();
    assert.equal(await page.locator('#count').textContent(), '8 / 8');
    assert.equal(await page.locator('#check-evidence').isVisible(), false);
    assert.equal(await lastTile.locator('.token.is-evidence').count(), 1);
    const readActions = () => page.locator('#check-result form').evaluate(form => Object.fromEntries(
      [...form.children].filter(action => !action.hidden).map(action => {
        const { left, right, top, bottom } = action.getBoundingClientRect();
        return [action.id, { left, right, top, bottom, color: getComputedStyle(action).backgroundColor }];
      }),
    ));
    const assertSecondaryRow = actions => {
      const exit = actions['check-levels'];
      const board = actions['check-close'];
      assert.ok(exit.right < board.left);
      assert.equal(exit.top, board.top);
      assert.notEqual(exit.color, board.color);
    };
    const rejectedAttempt = page.waitForResponse(response => response.url().endsWith('/api/levels/alcion-popa/check'));
    await page.locator('#check').click();
    const rejection = await rejectedAttempt;
    assert.equal(rejection.status(), 200);
    const rejectionData = await rejection.json();
    assert.equal(rejectionData.misplaced.length, 2);
    assert.equal(rejectionData.evidence, undefined);
    await page.getByRole('heading', { name: 'Revisa las posiciones' }).waitFor();
    await page.locator('#check-levels').waitFor();
    assertSecondaryRow(await readActions());
    assert.equal(await page.locator('#check-evidence').isVisible(), false);
    await page.getByRole('button', { name: 'Volver al tablero' }).click();
    for (let turn = 0; turn < 3; turn++) await page.locator('#undo').click();
    await place(firstPerson);
    await place(secondPerson);
    await piece.click();
    const differentIndex = [...level.tiles.join('')].findIndex((tile, index) =>
      tile === '.' && !Object.values(level.solution).includes(index));
    const differentTile = tileAt(differentIndex);
    await differentTile.click();
    assert.equal(await differentTile.locator('.token.is-evidence').textContent(), '?');
    const wrongEvidence = page.waitForResponse(response => response.url().endsWith('/api/levels/alcion-popa/check'));
    await page.locator('#check').click();
    const wrongEvidenceResult = await (await wrongEvidence).json();
    assert.equal(wrongEvidenceResult.misplaced.length, 1);
    assert.equal(wrongEvidenceResult.evidence, undefined);
    await page.getByRole('heading', { name: 'Revisa las posiciones' }).waitFor();
    await page.getByRole('button', { name: 'Volver al tablero' }).click();
    await page.locator('#undo').click();
    assert.equal(await differentTile.locator('.note').count(), 0);
    await piece.click();
    await lastTile.click();
    await page.locator('#check').click();
    await page.getByRole('heading', { name: 'Pista recuperada' }).waitFor();
    assert.equal(await page.locator('#check-evidence-title').textContent(), 'Llave inglesa con sangre');
    assert.equal(await page.locator('.check-evidence-next').textContent(), 'Sala de máquinas');
    assert.match(await page.locator('.check-evidence-art').getAttribute('src'), /\/evidence\/wrench\.svg$/);
    assert.equal(await page.locator('#check-reveal').isVisible(), false);
    await page.locator('#check-next').waitFor();
    await page.locator('#check-levels').waitFor();
    const actions = await readActions();
    assertSecondaryRow(actions);
    assert.equal(actions['check-next'].left, actions['check-levels'].left);
    assert.equal(actions['check-next'].right, actions['check-close'].right);
    assert.ok(actions['check-next'].bottom < actions['check-close'].top);
    assert.equal(await page.locator('#check-next').getAttribute('href'), '/level/alcion-maquinas/');
    await page.locator('#check-levels').click();
    const resume = pack.getByRole('link', { name: 'Continuar caso' });
    await resume.waitFor();
    assert.equal(await intro.isVisible(), false);
    assert.equal(await resume.getAttribute('href'), '/level/alcion-maquinas/');
    assert.equal(await pack.locator('.package-progress').textContent(), '1 escena resuelta');
    assert.equal(await sceneList.locator('li').count(), 6);
    assert.equal(await sceneList.getByRole('link').count(), 2);
    assert.equal(await sceneList.locator('[aria-disabled="true"]').count(), 4);
    assert.equal(await sceneList.getByRole('link', { name: /Sala de máquinas/ }).count(), 1);
    assert.equal(await deck.getByRole('link').count(), 2);
    assert.equal(await deck.locator('.map-hatch').count(), 4);
    assert.equal(await lockedHatch.count(), 0);
    assert.equal(await deck.locator('.map-sectors').evaluate(clipPath), hullShape);
    assert.deepEqual(await deck.locator('a[href="/level/alcion-maquinas/"]').evaluate(sectorLayout), lockedLayout);
    const machines = require('../levels/caso/alcion-maquinas.json');
    assert.equal(await deck.locator('.map-tile').count(), 48 + machines.room_map.join('').replaceAll('-', '').length);
    assert.equal((await context.request.get(`${app.origin}/api/levels/alcion-maquinas`)).status(), 200);
    assert.equal((await context.request.get(`${app.origin}/api/levels/alcion-comedor`)).status(), 404);
    assert.equal((await context.request.get(`${app.origin}/api/levels/alcion-puente`)).status(), 404);
  } finally {
    await context.close();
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
    const tipButton = tip.getByRole('button', { name: 'Entendido' });
    assert.equal(await tipButton.isDisabled(), true);
    assert.equal(await tipButton.getAttribute('data-tip-loading'), '');
    const [textColor, outlineColor] = await tip.evaluate(dialog => [
      getComputedStyle(dialog.querySelector('.color-tip-example strong')).backgroundColor,
      getComputedStyle(dialog.querySelector('.clue-object-outline')).stroke,
    ]);
    assert.equal(textColor, outlineColor);
    assert.deepEqual(await tip.locator('.color-tip-grid').evaluate(grid => grid.getAnimations({ subtree: true }).map(animation => animation.animationName)), []);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const pulse = await tip.locator('.color-tip-grid').evaluate(grid => {
      for (const animation of grid.getAnimations({ subtree: true })) {
        animation.pause();
        animation.currentTime = 600;
      }
      return {
        stroke: getComputedStyle(grid.querySelector('.clue-object-outline')).strokeWidth,
        seat: getComputedStyle(grid.querySelector('.color-tip-seat')).translate,
        anchor: getComputedStyle(grid.querySelector('.color-tip-anchor')).translate,
      };
    });
    assert.deepEqual(pulse, { stroke: '4px', seat: '2px', anchor: 'none' });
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
    assert.equal(await page.locator('.board-viewport .board-clue-outlines rect').count(), 2);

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
  const context = await player(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/level/la-escala-del-crucero/');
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

test('Marcar una casilla de un tablero experto actualiza solo su etiqueta', async () => {
  const context = await player(browser);
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/level/la-escala-del-crucero/');
    await page.locator('#cross').click();
    const cell = page.locator('#cells .cell:not(.is-obstacle)').first();
    await cell.evaluate(target => {
      window.changedCells = [];
      new MutationObserver(records => {
        window.changedCells.push(...records.map(record => record.target === target));
      }).observe(document.querySelector('#cells'), {
        attributes: true, subtree: true, attributeFilter: ['aria-label'],
      });
    });
    await cell.click();
    assert.match(await cell.getAttribute('aria-label'), /X manual$/);
    const cells = await page.evaluate(() => window.changedCells);
    assert.equal(cells.length, 1);
    assert.equal(cells[0], true);
  } finally {
    await context.close();
  }
});

test('Cambiar de personaje en un tablero experto conserva las notas y solo actualiza la selección', async () => {
  const context = await player(browser, { reducedMotion: 'no-preference' });
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/level/la-escala-del-crucero/');
    const people = page.locator('#people .person');
    const previous = people.and(page.locator('[aria-pressed="true"]'));
    const previousIndex = await previous.evaluate(button => [...button.parentElement.children].indexOf(button));
    const nextIndex = previousIndex === 0 ? 1 : 0;
    const cell = page.locator('#cells .cell:not(.is-obstacle)').first();
    const note = cell.locator('.note');
    await cell.click();
    const savedNote = await note.elementHandle();
    assert.ok(savedNote);
    await page.evaluate(() => {
      const roster = document.querySelector('#people');
      window.selectionChanges = [];
      new MutationObserver(records => {
        window.selectionChanges.push(...records.map(record => [...roster.children].indexOf(record.target)));
      }).observe(roster, { subtree: true, attributeFilter: ['aria-pressed'] });
    });
    const next = people.nth(nextIndex);
    await next.click();
    assert.equal(await next.getAttribute('aria-pressed'), 'true');
    assert.equal(await people.nth(previousIndex).getAttribute('aria-pressed'), 'false');
    assert.equal(await note.evaluate((node, original) => node === original && !node.classList.contains('note-active'), savedNote), true);
    assert.deepEqual(await page.evaluate(() => window.selectionChanges.sort()), [previousIndex, nextIndex].sort());
    const outline = page.locator('.board-viewport .board-clue-outlines > *').first();
    assert.equal(await outline.evaluate(node => node.getAnimations().length), 0);
    assert.equal(await outline.evaluate(node => getComputedStyle(node).filter), 'none');
    await page.reload();
    await page.locator('#page-loading').waitFor({ state: 'detached' });
    assert.equal(await next.getAttribute('aria-pressed'), 'true');
    assert.equal(await note.count(), 1);
  } finally {
    await context.close();
  }
});

test('La pantalla de carga cubre el nivel mientras se prepara una textura del suelo', async () => {
  const context = await player(browser);
  const page = await context.newPage();
  let releaseTexture;
  const textureReady = new Promise(resolve => { releaseTexture = resolve; });
  try {
    await page.route('**/suelo-parquet.svg', async route => {
      await textureReady;
      await route.continue();
    });
    const textureRequested = page.waitForRequest(request => request.url().endsWith('/suelo-parquet.svg'));
    await page.goto(app.origin + '/level/la-escala-del-crucero/', { waitUntil: 'domcontentloaded' });
    await textureRequested;
    const screen = page.locator('#page-loading');
    await assert.rejects(screen.waitFor({ state: 'detached', timeout: 2000 }), { name: 'TimeoutError' });
    assert.equal(await page.locator('#page-content').evaluate(content => content.inert), true);
    assert.equal(await page.locator('#puzzle-time').textContent(), '00:00');
    releaseTexture();
    await screen.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#cells .cell').count(), 256);
    assert.equal(await page.locator('#page-content').evaluate(content => content.inert), false);
    await page.locator('.puzzle-clock[aria-label="Tiempo de juego"]').waitFor();
  } finally {
    releaseTexture();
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

test('Developer respeta el modo del servidor y conserva el tablero cuando falla una petición', async () => {
  const dev = await startApp({ env: { GAME_DEV_MODE: 'true' } });
  const context = await player(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    const level = catalog[0];
    await open(page, app.origin, level.url);
    assert.equal(await page.locator('#developer-panel').count(), 0);
    await open(page, dev.origin, '/levels');
    assert.equal(await page.locator('#developer-panel').count(), 0);
    await open(page, dev.origin, level.url);
    const panel = page.locator('#developer-panel');
    const toggle = panel.locator('summary');
    const complete = page.locator('#developer-complete');
    const reset = page.locator('#developer-reset');
    const count = page.locator('#count');
    assert.equal(await panel.getAttribute('open'), null);
    await toggle.press('Enter');
    const bounds = await panel.boundingBox();
    assert.ok(bounds.x > 195 && bounds.x + bounds.width < 390);
    assert.ok(bounds.y > 422 && bounds.y + bounds.height < 844);
    await page.locator('#cells .cell:enabled:not([aria-disabled="true"])').first().press('Shift+Enter');
    assert.match(await count.textContent(), /^1 \/ /);
    await reset.click();
    assert.match(await count.textContent(), /^0 \/ /);
    await page.locator('#undo').press('Enter');
    assert.match(await count.textContent(), /^1 \/ /);

    await page.route('**/walkthrough', route => route.abort(), { times: 1 });
    await complete.click();
    await page.getByText('No se pudo cargar la solución. Inténtalo otra vez.').waitFor();
    assert.match(await count.textContent(), /^1 \/ /);
    await page.route('**/check', route => route.abort(), { times: 1 });
    await complete.click();
    await page.getByText('No se pudo comprobar', { exact: true }).waitFor();
    assert.match(await count.textContent(), /^1 \/ /);
    await page.locator('#check-close').click();
    await complete.click();
    await page.getByText('Caso resuelto', { exact: true }).first().waitFor();
    await page.locator('#check-close').click();
    assert.ok(await complete.isDisabled());
    await open(page, dev.origin, level.url);
    await page.locator('#replay-no').click();
    await toggle.click();
    assert.ok(await complete.isDisabled());
    await reset.click();
    await page.locator('#replay-no').click();
    assert.ok(await complete.isDisabled());
    await reset.click();
    await page.locator('#replay-yes').click();
    await page.locator('#replay-dialog').waitFor({ state: 'hidden' });
    assert.match(await count.textContent(), /^0 \/ /);
    assert.ok(await complete.isEnabled());
  } finally {
    await context.close();
    await dev.close();
  }
});

test('Developer guarda el hallazgo del Alción en la cuenta y desbloquea la escena siguiente', async () => {
  const dev = await startApp({ guestOnly: false, env: { GAME_DEV_MODE: 'true' } });
  const context = await player(browser);
  try {
    const registration = await context.request.post(dev.origin + '/api/auth/register', {
      headers: { 'X-Game-Request': '1' },
      data: { username: 'developer_qa', password: 'temporary-player-passphrase' },
    });
    assert.equal(registration.status(), 200);
    await context.addInitScript(() => localStorage.setItem('archivo-nocturno:tutorial:account:developer_qa', '1'));
    const page = await context.newPage();
    await open(page, dev.origin, '/level/alcion-popa/');
    await page.locator('#developer-panel summary').click();
    await page.locator('#developer-complete').click();
    const next = page.locator('#check-next');
    await next.waitFor();
    assert.equal(await next.getAttribute('href'), '/level/alcion-maquinas/');
    await open(page, dev.origin, '/level/alcion-popa/');
    assert.ok(await page.locator('#developer-complete').isDisabled());
    assert.equal((await open(page, dev.origin, '/level/alcion-maquinas/')).status(), 200);
    assert.equal(await page.locator('.case').getAttribute('data-level-id'), 'alcion-maquinas');
  } finally {
    await context.close();
    await dev.close();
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
    assert.match(await page.getByRole('link', { name: 'Báscula de carga', exact: true }).getAttribute('href'), /cobre-bascula\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Hierro remachado', exact: true }).getAttribute('href'), /suelo-hierro-remachado\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Sombrero de ala ancha', exact: true }).getAttribute('href'), /helmet-cobre-sombrero\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Contenedor aéreo', exact: true }).getAttribute('href'), /condor-contenedor\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Piso de carga aérea', exact: true }).getAttribute('href'), /suelo-piso-carga-aerea\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Gorra de comandante', exact: true }).getAttribute('href'), /helmet-condor-gorra\.svg$/);
    const zoo = page.locator('#zoologico');
    const crocodile = zoo.getByRole('link', { name: 'Cocodrilo', exact: true });
    assert.match(await crocodile.getAttribute('href'), /zoo-cocodrilo\.svg$/);
    await crocodile.focus();
    assert.equal(await zoo.locator('.example-cell.is-highlighted').count(), 2);
    assert.match(await page.getByRole('link', { name: 'Peón', exact: true }).getAttribute('href'), /peon-ajedrez\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Torre', exact: true }).getAttribute('href'), /torre-ajedrez\.svg$/);
    assert.match(await page.getByRole('link', { name: 'Damero de ajedrez', exact: true }).getAttribute('href'), /suelo-damero-ajedrez\.svg$/);
  } finally {
    await context.close();
    await accounts.close();
  }
});

test('El nivel de ajedrez renderiza el damero, las piezas, las pistas de captura y el cierre por jaque', async () => {
  const level = catalog.find(item => item.id === 'el-ultimo-jaque');
  assert(level);
  const { participants, solution } = require(`../levels/clasico/${level.id}.json`);
  const context = await player(browser);
  try {
    const page = await context.newPage();
    await open(page, app.origin, '/levels');
    const pack = page.locator('#chess-package');
    await pack.waitFor();
    assert.match(await pack.locator('#chess-package-icon').getAttribute('src'), /paquete-ajedrez\.svg$/);
    assert.equal(await pack.locator('#chess-package-total').textContent(), '20');
    assert.equal(await pack.locator('#chess-package-solved').textContent(), '0');
    assert.equal(await pack.locator('.level-card').count(), 20);
    await pack.locator('.level-package-header').click();
    assert.equal(await pack.evaluate(node => node.open), true);
    await open(page, app.origin, level.url);
    await page.locator('dialog[data-level-tag="reglas-del-caso"]').getByRole('button', { name: 'Entendido' }).click();
    await page.locator('.board-viewport.chess-board').waitFor();
    assert.equal(await page.locator('#cells .cell[data-checker="light"]').count(), 32);
    assert.equal(await page.locator('#cells .cell[data-checker="dark"]').count(), 32);
    assert.equal(await page.locator('#room-labels .room-label').count(), 0);
    assert.match(await page.locator('#case-rules-list').textContent(), /amenaza en jaque al Rey blanco/);

    const portraitLayers = await page.locator('#people .person').evaluateAll(cards => Object.fromEntries(cards.map(card => [
      card.querySelector('.person-name-text').textContent,
      [...card.querySelectorAll('.portrait .character-portrait use')].map(layer => layer.getAttribute('href')),
    ])));
    for (const { name, piece } of participants) {
      assert.deepEqual(portraitLayers[name], [`#portrait-piece-${piece}`]);
    }
    assert.match(await page.locator('#people').textContent(), /Podría capturar a Alfil negro \(B\)\./);
    assert.match(await page.locator('#people').textContent(), /A dos filas de Rey negro \(G\)\./);
    assert.match(await page.locator('#people').textContent(), /Al sureste de Caballo blanco \(C\)\./);

    for (const person of participants) {
      const name = page.locator('.person-name-text', { hasText: new RegExp(`^${person.name}$`) });
      await page.locator('#people .person').filter({ has: name }).click();
      const index = solution[person.initial];
      const row = Math.floor(index / level.size) + 1;
      const column = 'ABCDEFGH'[index % level.size];
      await page.locator(`#cells button[aria-label^="Fila ${row}, columna ${column}."]`).press('Shift+Enter');
    }
    await page.locator('#check').click();
    await page.getByRole('heading', { name: 'Caso resuelto' }).waitFor();
    assert.equal(await page.locator('#check-message').textContent(), 'Amenazaba al rey en jaque.');
    assert.equal(await page.locator('#check-culprit figcaption strong').textContent(), 'Caballo negro');
    assert.equal(await page.locator('#check-victim figcaption strong').textContent(), 'Rey blanco');

    const newLevel = catalog.find(item => item.id === 'el-color-del-jaque');
    assert.equal(newLevel.difficulty, 'medium');
    await open(page, app.origin, newLevel.url);
    await page.locator('dialog[data-level-tag="objetos-por-color"]').getByRole('button', { name: 'Entendido' }).click();
    assert.match(await page.locator('#case-rules-list').textContent(), /amenaza en jaque al Rey negro/);
    assert.match(await page.locator('#people').textContent(), /En una casilla (clara|oscura)\./);
    assert.match(await page.locator('#people').textContent(), /En la misma diagonal que Rey negro \(H\)\./);
  } finally {
    await context.close();
  }
});
