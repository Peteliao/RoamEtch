import { test, expect, type Page } from '@playwright/test';
import { blockExternal, gotoTab } from './utils';

async function openRecording(page: Page, minPoints = 2) {
  await blockExternal(page);
  await page.goto('/?sim=1');
  await expect(page.locator('#view-record.active')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => Boolean(window.__lt?.recorder))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThanOrEqual(minPoints);
}

async function finishRecording(page: Page) {
  await page.locator('.rec-btn.stop').click();
  const result = page.locator('.record-result-sheet');
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);
  return result;
}

async function hold(page: Page, selector: string, duration = 1600) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`Missing gesture target: ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(duration);
  await page.mouse.up();
}

async function instrumentMap(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    const map = w.__lt.shell.getViews().record.getMap();
    const setTrackData = map.setTrackData.bind(map);
    const fitTrack = map.fitTrack.bind(map);
    w.__recordFinishedMap = map;
    w.__recordMapProbe = { setCalls: 0, fitCalls: 0, pointCount: 0, fitPaddings: [] as number[] };
    map.setTrackData = (segments: any[], waypoints: any[]) => {
      w.__recordMapProbe.setCalls++;
      w.__recordMapProbe.pointCount = segments.reduce((sum: number, segment: any) => sum + segment.points.length, 0);
      return setTrackData(segments, waypoints);
    };
    map.fitTrack = (...args: any[]) => {
      w.__recordMapProbe.fitCalls++;
      w.__recordMapProbe.fitPaddings.push(map.map.getPadding().bottom);
      return fitTrack(...args);
    };
  });
}

async function trackFraming(page: Page) {
  return page.evaluate(async () => {
    const { toDisplay } = await import('/src/core/coords.ts');
    const track = window.__lt.shell.getViews().record.getMap();
    const points = track.segments.flatMap((segment: any) => segment.points || [])
      .map((point: any) => track.map.project(toDisplay(point.lon, point.lat, track.coordSystem)));
    const padding = track.map.getPadding();
    return {
      count: points.length,
      inside: points.every((point: any) => point.x >= padding.left - 1
        && point.x <= track.container.clientWidth - padding.right + 1
        && point.y >= padding.top - 1
        && point.y <= track.container.clientHeight - padding.bottom + 1),
      currentBottomPadding: padding.bottom
    };
  });
}

async function installPendingLocationMock(page: Page) {
  await page.addInitScript(() => {
    const mock: any = { currentCalls: 0, succeed: null, fail: null };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(success: any, failure: any) {
          mock.currentCalls++;
          mock.succeed = success;
          mock.fail = failure;
        },
        watchPosition() { return 1; },
        clearWatch() {}
      }
    });
    (window as any).__pendingGeoMock = mock;
  });
}

test('finished recording keeps its fitted track after Save and clears it only on explicit exit', async ({ page }) => {
  await openRecording(page);
  await instrumentMap(page);
  const result = await finishRecording(page);

  await expect(result).toHaveCount(1);
  await expect(result).toHaveAttribute('aria-modal', 'false');
  const input = result.locator('input[type="text"]');
  await expect(input).toHaveAttribute('maxlength', '60');
  expect(await input.getAttribute('autofocus')).toBeNull();
  expect(await input.evaluate((node) => document.activeElement === node)).toBe(false);
  await expect(result.locator('[data-result-action="analysis"]')).toBeVisible();
  await expect(result.locator('[data-result-action="export"]')).toBeVisible();
  await expect(result.locator('[data-result-action="done"]')).toBeVisible();

  await expect.poll(() => page.evaluate(() => (window as any).__recordMapProbe.pointCount)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__recordMapProbe.fitCalls)).toBeGreaterThanOrEqual(2);
  await expect.poll(() => page.evaluate(() => (window as any).__recordFinishedMap.map.isMoving())).toBe(false);
  const auto = await trackFraming(page);
  const lastFitPadding = await page.evaluate(() => (window as any).__recordMapProbe.fitPaddings.at(-1));
  expect(auto.count).toBeGreaterThan(0);
  expect(auto.inside).toBe(true);
  expect(lastFitPadding).toBe(auto.currentBottomPadding);
  await expect(page.locator('.vt-name')).toContainText('正在查看');
  await expect(page.locator('#view-record.active')).toBeVisible();

  await result.locator('[data-result-action="done"]').click();
  await expect(result).toHaveCount(0);
  await expect(page.locator('.vt-name')).toBeVisible();
  const retained = await page.evaluate(() => {
    const w = window as any;
    const map = w.__lt.shell.getViews().record.getMap();
    return {
      sameMap: map === w.__recordFinishedMap,
      points: map.segments.reduce((sum: number, segment: any) => sum + segment.points.length, 0),
      liveMode: map.liveMode
    };
  });
  expect(retained.sameMap).toBe(true);
  expect(retained.points).toBeGreaterThan(0);
  expect(retained.liveMode).toBe(false);

  await page.locator('.vt-name').locator('..').getByRole('button', { name: '退出查看', exact: true }).click();
  await expect(page.locator('.vt-name')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__lt.shell.getViews().record.getMap().segments.length)).toBe(0);
});

test('a pending idle fix cannot recenter the finished track after Save', async ({ page }) => {
  await installPendingLocationMock(page);
  await openRecording(page);
  await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    const flyTo = map.flyTo.bind(map);
    window.__idleFlyCalls = 0;
    map.flyTo = (...args: any[]) => {
      window.__idleFlyCalls++;
      return flyTo(...args);
    };
  });
  const result = await finishRecording(page);
  await result.locator('[data-result-action="done"]').click();
  await expect(result).toHaveCount(0);

  await page.evaluate(() => {
    (window as any).__pendingGeoMock.succeed({
      coords: { latitude: 30.26, longitude: 120.16, accuracy: 5, altitude: 10, heading: 0 },
      timestamp: Date.now()
    });
  });

  expect(await page.evaluate(() => (window as any).__idleFlyCalls)).toBe(0);
  await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
  expect((await trackFraming(page)).inside).toBe(true);
});

test('exiting a finished trip clears the stale marker and reacquires a fresh fix', async ({ page }) => {
  await installPendingLocationMock(page);
  await openRecording(page);
  await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    map.updatePosition(30, 120, 5, null);
  });
  const result = await finishRecording(page);
  await result.locator('[data-result-action="done"]').click();
  await expect(result).toHaveCount(0);
  const before = await page.evaluate(() => (window as any).__pendingGeoMock.currentCalls);

  await page.getByRole('button', { name: '退出查看', exact: true }).click();
  await expect(page.locator('.vt-name')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__pendingGeoMock.currentCalls)).toBeGreaterThan(before);
  expect(await page.evaluate(() => Boolean(window.__lt.shell.getViews().record.getMap().posMarker))).toBe(false);

  await page.evaluate(() => {
    (window as any).__pendingGeoMock.succeed({
      coords: { latitude: 30.26, longitude: 120.16, accuracy: 5, altitude: 10, heading: 0 },
      timestamp: Date.now()
    });
  });
  await expect.poll(() => page.evaluate(() => Boolean(window.__lt.shell.getViews().record.getMap().posMarker))).toBe(true);
  expect(await page.evaluate(() => window.__lt.shell.getViews().record.getMap().follow)).toBe(true);
});

test('browser back dismisses the result sheet and keeps the finished trip', async ({ page }) => {
  await openRecording(page);
  const tripId = await page.evaluate(() => window.__lt.recorder.rec.tripId);
  const result = await finishRecording(page);
  await page.goBack();
  await expect(result).toHaveCount(0);
  await expect(page.locator('#view-record.active')).toBeVisible();
  await expect(page.locator('.vt-name')).toBeVisible();
  expect(await page.evaluate(async (id) => (await window.__lt.store.db.trips.get(id))?.status, tripId)).toBe('finished');
});

test('inline rename failures keep the sheet and edited name, while duplicate closes share one save', async ({ page }) => {
  await openRecording(page);
  const tripId = await page.evaluate(() => window.__lt.recorder.rec.tripId);
  const result = await finishRecording(page);
  const input = result.locator('input[type="text"]');
  const originalName = await input.inputValue();

  await page.evaluate(() => {
    const w = window as any;
    const table = w.__lt.store.db.trips;
    const original = table.update;
    w.__renameProbe = { nameWrites: 0, failNext: true };
    w.__restoreTripUpdate = () => { table.update = original; };
    table.update = async (...args: any[]) => {
      if (args[1] && Object.prototype.hasOwnProperty.call(args[1], 'name')) {
        w.__renameProbe.nameWrites++;
        await table.get(args[0]);
        if (w.__renameProbe.failNext) {
          w.__renameProbe.failNext = false;
          throw new Error('forced rename failure');
        }
      }
      return original.apply(table, args);
    };
  });

  await input.fill('  重命名验收  ');
  await page.evaluate(() => {
    const button = document.querySelector('[data-result-action="done"]') as HTMLButtonElement;
    button.click();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await expect(result.locator('[role="alert"]')).toContainText('名称保存失败');
  await expect(result).toBeVisible();
  await expect(input).toHaveValue('重命名验收');
  await expect(result.locator('[data-result-action="done"]')).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__renameProbe.nameWrites)).toBe(1);
  expect(await page.evaluate(async (id) => (await window.__lt.store.db.trips.get(id)).name, tripId)).toBe(originalName);

  await page.evaluate(() => {
    const button = document.querySelector('[data-result-action="done"]') as HTMLButtonElement;
    button.click();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await expect(result).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__renameProbe.nameWrites)).toBe(2);
  expect(await page.evaluate(async (id) => (await window.__lt.store.db.trips.get(id)).name, tripId)).toBe('重命名验收');
  await page.evaluate(() => (window as any).__restoreTripUpdate());
});

for (const [action, section] of [['analysis', 'overview'], ['export', 'share']] as const) {
  test(`${action} persists the inline name before injected navigation`, async ({ page }) => {
    await openRecording(page);
    const tripId = await page.evaluate(() => window.__lt.recorder.rec.tripId);
    const result = await finishRecording(page);
    const name = `${action === 'analysis' ? '分析' : '分享'}导航验收`;
    await result.locator('input[type="text"]').fill(name);
    await result.locator(`[data-result-action="${action}"]`).click();

    await expect(page.locator('#view-trips.active')).toBeVisible();
    await expect(page.locator('#trip-detail.active')).toBeVisible();
    await expect(page.locator('.trip-detail-select')).toHaveValue(tripId!);
    await expect(page.locator('.trip-detail-title')).toHaveText(name);
    await expect(page.locator('#trip-detail')).toHaveAttribute('data-section', section);
    await expect(result).toHaveCount(0);
    expect(await page.evaluate(async (id) => (await window.__lt.store.db.trips.get(id)).name, tripId)).toBe(name);
  });
}

test('pocket lock is passive, keeps recording, and restores the same paused map on hold unlock', async ({ page }) => {
  await openRecording(page);
  const entry = page.locator('.power-lock-entry');
  await expect(entry).toBeEnabled();
  await expect(entry).toHaveAttribute('aria-label', 'OLED 口袋锁');
  await expect(entry.locator('xpath=..')).toHaveClass(/map-tools/);
  await expect(page.locator('.lp-head .power-lock-entry')).toHaveCount(0);
  const box = await entry.boundingBox();
  expect(box?.width).toBe(44);
  expect(box?.height).toBe(44);
  const collapsedBefore = await page.locator('.lp-head').evaluate((node) => node.parentElement?.classList.contains('collapsed'));
  const before = await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    window.__pocketMap = map;
    return { status: window.__lt.recorder.rec.status, points: window.__lt.recorder.rec.live?.pointCount || 0 };
  });

  await entry.click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  expect(await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    return map === (window as any).__pocketMap;
  })).toBe(true);
  expect(await page.evaluate(() => (window as any).__pocketMap._renderingPaused)).toBe(true);
  expect(await page.locator('.lp-head').evaluate((node) => node.parentElement?.classList.contains('collapsed'))).toBe(collapsedBefore);
  await expect(page.locator('.ps-lock-status')).toContainText('不会改变记录状态');
  await expect(page.locator('#oled-dash button')).toHaveCount(2);
  await expect(page.locator('#oled-dash .ps-unlock')).toHaveAttribute('type', 'button');
  await expect(page.locator('[data-oled-action]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(before.points);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe(before.status);

  await page.locator('.ps-unlock').click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  await hold(page, '.ps-unlock');
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    return map === (window as any).__pocketMap && !map.destroyed && !map._renderingPaused;
  })).toBe(true);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');

  const result = await finishRecording(page);
  expect(await page.evaluate(() => {
    const map = window.__lt.shell.getViews().record.getMap();
    return !!map && map === (window as any).__pocketMap && map.segments.some((segment: any) => segment.points.length > 0);
  })).toBe(true);
  await expect(page.locator('.vt-name')).toBeVisible();
  await result.locator('[data-result-action="done"]').click();
  await expect(result).toHaveCount(0);
  await expect(entry).toBeDisabled();
  await expect(page.locator('.iconbtn[aria-label="编辑模式"]')).toBeDisabled();
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);

  await page.getByRole('button', { name: '退出查看', exact: true }).click();
  await expect(page.locator('.vt-name')).toHaveCount(0);
  await expect(entry).toBeEnabled();
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('finished');

  await entry.click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  await hold(page, '.ps-unlock');
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  await expect(entry).toBeEnabled();
});

test('super power saver stays true black and exits after a two-finger ten-second hold', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ltPopStates = [];
    window.addEventListener('popstate', () => {
      (window as any).__ltPopStates.push(history.state?.lt?.type || null);
    }, true);
  });
  await openRecording(page);
  const beforeThemeColor = await page.locator('meta[name="theme-color"]').getAttribute('content');
  const beforePoints = await page.evaluate(() => window.__lt.recorder.rec.live?.pointCount || 0);
  await page.locator('.power-lock-entry').click();
  const button = page.locator('.ps-super-save');
  await expect(button).toBeVisible();
  await expect(button).toContainText('超级省电模式');
  await expect(page.locator('#app')).toBeHidden();
  expect(await page.locator('#app').evaluate((node) => getComputedStyle(node).display)).toBe('none');
  await expect(page.locator('html')).not.toHaveClass(/super-power-save/);
  const touchGuard = await page.evaluate(() => {
    const dash = document.getElementById('oled-dash')!;
    const fire = (type: string, clientX: number, identifier: number) => {
      const touch = { identifier, clientX, clientY: 240 };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        changedTouches: { value: [touch] },
        touches: { value: type === 'touchend' ? [] : [touch] }
      });
      dash.dispatchEvent(event);
      return event.defaultPrevented;
    };
    return {
      edgeStart: fire('touchstart', 2, 41),
      edgeMove: fire('touchmove', 90, 41),
      edgeEnd: fire('touchend', 90, 41),
      centerStart: fire('touchstart', innerWidth / 2, 42)
    };
  });
  expect(touchGuard).toEqual({ edgeStart: true, edgeMove: true, edgeEnd: false, centerStart: false });
  await button.click();

  const dash = page.locator('#oled-dash');
  await expect(dash).toHaveClass(/super-power-save/);
  const statusBar = await page.evaluate(() => ({
    standalone: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
    style: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content'),
    viewportFit: document.querySelector('meta[name="viewport"]')?.getAttribute('content'),
    color: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    themeColorCount: document.querySelectorAll('meta[name="theme-color"]').length
  }));
  expect(statusBar).toEqual({
    standalone: 'yes',
    style: 'black-translucent',
    viewportFit: expect.stringContaining('viewport-fit=cover'),
    color: '#000000',
    themeColorCount: 1
  });
  const renderTree = await page.evaluate(() => {
    const app = document.getElementById('app')!;
    const dash = document.getElementById('oled-dash')!;
    return {
      rootClass: document.documentElement.classList.contains('super-power-save'),
      rootBackground: getComputedStyle(document.documentElement).backgroundColor,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
      appDisplay: getComputedStyle(app).display,
      appRects: app.getClientRects().length,
      dashOutsideApp: !app.contains(dash),
      dashPosition: getComputedStyle(dash).position
    };
  });
  expect(renderTree).toEqual({
    rootClass: true,
    rootBackground: 'rgb(0, 0, 0)',
    bodyBackground: 'rgb(0, 0, 0)',
    appDisplay: 'none',
    appRects: 0,
    dashOutsideApp: true,
    dashPosition: 'fixed'
  });
  const black = await dash.evaluate((node) => ({
    background: getComputedStyle(node).backgroundColor,
    zIndex: Number(getComputedStyle(node).zIndex),
    children: [...node.children].map((child) => getComputedStyle(child).visibility)
  }));
  expect(black.background).toBe('rgb(0, 0, 0)');
  expect(black.zIndex).toBeGreaterThan(500);
  expect(black.children.every((visibility) => visibility === 'hidden')).toBe(true);
  expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id)).toBe('oled-dash');
  await page.evaluate(() => history.back());
  await expect.poll(() => page.evaluate(() => (window as any).__ltPopStates.at(-1))).toBe('oled');
  await expect(dash).toHaveClass(/super-power-save/);
  await expect(page.locator('#app')).toBeHidden();
  expect(await page.evaluate(() => history.state?.lt?.type)).toBe('oled');

  await dash.dispatchEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 1 });
  await page.waitForTimeout(300);
  await expect(dash).toHaveClass(/super-power-save/);
  await dash.dispatchEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 0 });

  await dash.dispatchEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 1 });
  await dash.dispatchEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 300, clientY: 300, buttons: 1 });
  await page.waitForTimeout(300);
  await dash.dispatchEvent('pointermove', { pointerId: 12, pointerType: 'touch', clientX: 340, clientY: 300, buttons: 1 });
  await expect(dash).not.toHaveClass(/super-power-holding/);
  await dash.dispatchEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 0 });
  await dash.dispatchEvent('pointerup', { pointerId: 12, pointerType: 'touch', clientX: 340, clientY: 300, buttons: 0 });

  await dash.dispatchEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 1 });
  await dash.dispatchEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 300, clientY: 300, buttons: 1 });
  await expect(dash).not.toHaveClass(/super-power-save/, { timeout: 12_000 });
  await dash.dispatchEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 300, buttons: 0 });
  await dash.dispatchEvent('pointerup', { pointerId: 12, pointerType: 'touch', clientX: 300, clientY: 300, buttons: 0 });

  await expect(button).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/super-power-save/);
  await expect(page.locator('#app')).toBeHidden();
  expect(await page.locator('#app').evaluate((node) => getComputedStyle(node).display)).toBe('none');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#000000');
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThan(beforePoints);
  await page.locator('.ps-unlock').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  await expect(dash).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('html')).not.toHaveClass(/oled-lock/);
  await expect(page.locator('html')).not.toHaveClass(/super-power-save/);
  await expect(page.locator('#app')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state?.lt?.type)).toBe('view');
  expect(await page.evaluate(() => history.state?.lt?.view)).toBe('record');
  expect(beforeThemeColor).not.toBeNull();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', beforeThemeColor!);

  await page.locator('.power-lock-entry').click();
  await page.locator('.ps-super-save').click();
  await expect(page.locator('html')).toHaveClass(/super-power-save/);
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/core/i18n.ts');
    await setLanguage('en');
  });
  await expect(page.locator('html')).not.toHaveClass(/super-power-save/);
  await expect(page.locator('html')).not.toHaveClass(/oled-lock/);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
});

test('pocket lock brightness stays readable at its minimum and persists', async ({ page }) => {
  await openRecording(page);
  await page.locator('.power-lock-entry').click();
  const dash = page.locator('#oled-dash');
  const slider = page.locator('#oled-brightness');
  await expect(dash).toBeVisible();
  await expect(slider).toHaveAttribute('min', '35');
  await expect(slider).toHaveAttribute('max', '100');
  await expect(slider).toHaveValue('70');
  expect(await dash.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(0, 0, 0)');

  await slider.focus();
  await slider.press('Home');
  await expect(page.locator('.ps-brightness-value')).toHaveText('35%');
  await expect(slider).toHaveAttribute('aria-valuetext', '35%');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.settings.v1') || '{}').oledBrightness)).toBe(35);
  const minimum = await dash.evaluate((node) => {
    const style = getComputedStyle(node);
    const lock = node.querySelector('.ps-lock')!;
    return {
      primary: style.getPropertyValue('--oled-primary'),
      lockColor: getComputedStyle(lock).color,
      lockVisible: getComputedStyle(lock).visibility === 'visible'
    };
  });
  expect(minimum.primary).not.toBe('rgb(0, 0, 0)');
  expect(minimum.lockColor).not.toBe('rgb(0, 0, 0)');
  expect(minimum.lockVisible).toBe(true);
  await expect(page.locator('.ps-lock-status')).toBeVisible();

  await slider.press('End');
  await expect(page.locator('.ps-brightness-value')).toHaveText('100%');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.settings.v1') || '{}').oledBrightness)).toBe(100);
  await hold(page, '.ps-unlock');
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);

  await page.locator('.power-lock-entry').click();
  await expect(slider).toHaveValue('100');
  await expect(page.locator('.ps-brightness-value')).toHaveText('100%');
});

test('pocket lock unlock is keyboard accessible without adding recording controls', async ({ page }) => {
  await openRecording(page);
  await page.locator('.power-lock-entry').click();
  const unlock = page.locator('.ps-unlock');
  await expect(unlock).toBeVisible();
  expect(await unlock.evaluate((node) => node.tagName)).toBe('BUTTON');
  await unlock.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#oled-dash.active')).toHaveCount(0);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
});

test('a regular click finishes, suggests a name, saves a rename, and restores Auto with Start', async ({ page }) => {
  await openRecording(page);
  const tripId = await page.evaluate(() => window.__lt.recorder.rec.tripId);
  const result = page.locator('.record-result-sheet');

  await page.evaluate(() => { (window as any).__staleLive = window.__lt.recorder.rec.live; });
  await page.locator('.rec-btn.stop').click();

  await expect(result).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('finished');
  const input = result.locator('input[type="text"]');
  const defaultName = await input.inputValue();
  expect(defaultName.trim()).not.toBe('');
  expect(await page.evaluate(async (id) => {
    const trip = await window.__lt.store.db.trips.get(id);
    return { status: trip?.status, name: trip?.name };
  }, tripId)).toEqual({ status: 'finished', name: defaultName });

  await input.fill('  点击结束验收行程  ');
  await result.getByRole('button', { name: '保存', exact: true }).click();
  await expect(result).toHaveCount(0);
  expect(await page.evaluate(async (id) => (await window.__lt.store.db.trips.get(id))?.name, tripId)).toBe('点击结束验收行程');

  await expect(page.locator('.rec-btn.node')).toBeHidden();
  await expect(page.locator('.rec-btn.pause')).toBeHidden();
  await expect(page.locator('.rec-btn.stop')).toBeHidden();
  await expect(page.locator('.rec-pill.start')).toBeVisible();
  const activity = page.locator('.rec-buttons select.rec-pill');
  await expect(activity).toBeVisible();
  await expect(activity).toHaveValue('auto');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('localtrace.settings.v1') || '{}').activity)).toBe('auto');
  expect(await page.locator('.lp-compact .num, .lp-more-cell .num').allTextContents())
    .toEqual(Array(8).fill('--'));
  await expect(page.locator('.live-panel .sig-bars')).toHaveClass(/lv0/);
  await expect(page.locator('.live-panel .sig-txt')).toHaveText('--');
  await expect(page.locator('.lp-detail span:not([hidden])')).toHaveCount(0);
  await page.evaluate(async () => {
    const events = await import('/src/core/events.ts');
    events.emit('recorder:tick', { live: (window as any).__staleLive });
  });
  expect(await page.locator('.lp-compact .num, .lp-more-cell .num').allTextContents())
    .toEqual(Array(8).fill('--'));
});

test('record map centers the fix above the live metrics panel', async ({ page }) => {
  await openRecording(page);
  await expect.poll(() => page.evaluate(() => {
    const track = window.__lt.shell.getViews().record.getMap();
    const mapRect = track.container.getBoundingClientRect();
    const controlsRect = document.querySelector('.rec-controls').getBoundingClientRect();
    const padding = track.map.getPadding().bottom;
    const visibleCenterY = (mapRect.height - padding) / 2;
    return !!track.posMarker && !track.map.isMoving() && padding > 200
      && Math.abs(mapRect.bottom - controlsRect.top - padding) < 2
      && Math.abs(track.map.project(track.posMarker.getLngLat()).y - visibleCenterY) < 3;
  })).toBe(true);
  const layout = await page.evaluate(() => {
    const track = window.__lt.shell.getViews().record.getMap();
    const point = track.map.project(track.posMarker.getLngLat());
    const mapRect = track.container.getBoundingClientRect();
    const controlsRect = document.querySelector('.rec-controls').getBoundingClientRect();
    return {
      markerY: point.y,
      visibleCenterY: (mapRect.height - track.map.getPadding().bottom) / 2,
      measuredInset: mapRect.bottom - controlsRect.top,
      padding: track.map.getPadding().bottom,
      mapHeight: mapRect.height,
      center: track.map.getCenter(),
      marker: track.posMarker.getLngLat(),
      follow: track.follow
    };
  });
  expect(Math.abs(layout.markerY - layout.visibleCenterY), JSON.stringify(layout)).toBeLessThan(3);
  expect(Math.abs(layout.measuredInset - layout.padding)).toBeLessThan(2);
  await page.locator('.lp-head').click();
  await expect.poll(() => page.evaluate(() => {
    const track = window.__lt.shell.getViews().record.getMap();
    return track.map.getPadding().bottom;
  })).toBeLessThan(layout.padding - 40);
  const collapsed = await page.evaluate(() => {
    const track = window.__lt.shell.getViews().record.getMap();
    const point = track.map.project(track.posMarker.getLngLat());
    return { markerY: point.y, visibleCenterY: (track.container.clientHeight - track.map.getPadding().bottom) / 2 };
  });
  expect(Math.abs(collapsed.markerY - collapsed.visibleCenterY)).toBeLessThan(3);
});

test('record keyboard shortcuts ignore repeats, interactive targets, other views, and overlays', async ({ page }) => {
  await openRecording(page);
  const pressBody = (init: KeyboardEventInit = {}) => page.evaluate((options) => {
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true, ...options });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  }, init);

  expect(await pressBody()).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.status)).toBe('paused');
  expect(await pressBody({ repeat: true })).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('paused');

  await expect(page.locator('.rec-btn.resume')).toBeVisible();
  const interactivePrevented = await page.locator('.rec-btn.resume').evaluate((button) => {
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(interactivePrevented).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('paused');
  const editablePrevented = await page.evaluate(() => {
    const select = document.querySelector('.live-act-select') as HTMLSelectElement;
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    select.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(editablePrevented).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('paused');

  expect(await pressBody()).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
  await page.locator('.map-layer-pill').click();
  await expect(page.locator('.modal-backdrop')).toBeVisible();
  expect(await pressBody()).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);

  await gotoTab(page, 'trips');
  expect(await pressBody()).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
  await gotoTab(page, 'record');

  await page.locator('.rec-btn.node').click();
  await page.locator('.sheet-row').filter({ hasText: '拍照节点' }).click();
  await expect(page.locator('.cam-overlay')).toBeVisible();
  expect(await pressBody()).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
  await page.locator('.cam-close').click();
  await expect(page.locator('.cam-overlay')).toHaveCount(0);

  await page.locator('.power-lock-entry').click();
  await expect(page.locator('#oled-dash.active')).toBeVisible();
  expect(await pressBody()).toBe(false);
  expect(await page.evaluate(() => window.__lt.recorder.rec.status)).toBe('recording');
});
