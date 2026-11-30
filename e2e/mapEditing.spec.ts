import { test, expect } from '@playwright/test';
import { blockExternal, gotoTab, openDemo } from './utils';

test('finished trip map auto-fits the full track and manual overview restores it', async ({ page }) => {
  await blockExternal(page);
  await openDemo(page);
  const overviewMarkers = await page.locator('.analysis-overview .wp-marker').evaluateAll((nodes) => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    const container = node.closest('.maplibregl-map')!.getBoundingClientRect();
    const matrix = new DOMMatrix(getComputedStyle(node).transform);
    return {
      anchorX: rect.left + rect.width / 2 - container.left - matrix.m41,
      anchorY: rect.top + rect.height / 2 - container.top - matrix.m42,
      halfWidth: rect.width / 2,
      halfHeight: rect.height / 2,
      scale: getComputedStyle(node).scale,
      transform: (node as HTMLElement).style.transform
    };
  }));
  expect(overviewMarkers.length).toBeGreaterThan(0);
  for (const marker of overviewMarkers) {
    expect(marker.scale).toBe('none');
    expect(marker.transform).toContain('translate(-50%, -50%)');
    expect(Math.abs(marker.anchorX - marker.halfWidth)).toBeLessThan(0.75);
    expect(Math.abs(marker.anchorY - marker.halfHeight)).toBeLessThan(0.75);
  }
  await page.locator('#trip-detail').getByRole('button', { name: '在地图查看' }).click();
  await expect(page.locator('.view-trip-bar')).toBeVisible();
  const framing = () => page.evaluate(async () => {
    const { toDisplay } = await import('/src/core/coords.ts');
    const track = window.__lt.shell.getViews().record.getMap();
    const points = track.segments.flatMap((segment: any) => segment.points || [])
      .map((point: any) => track.map.project(toDisplay(point.lon, point.lat, track.coordSystem)));
    const padding = track.map.getPadding();
    const xs = points.map((point: any) => point.x);
    const ys = points.map((point: any) => point.y);
    const visibleW = track.container.clientWidth - padding.left - padding.right;
    const visibleH = track.container.clientHeight - padding.top - padding.bottom;
    return {
      count: points.length,
      inside: points.every((point: any) => point.x >= padding.left - 1
        && point.x <= track.container.clientWidth - padding.right + 1
        && point.y >= padding.top - 1
        && point.y <= track.container.clientHeight - padding.bottom + 1),
      fill: Math.max((Math.max(...xs) - Math.min(...xs)) / visibleW, (Math.max(...ys) - Math.min(...ys)) / visibleH)
    };
  });
  await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
  const auto = await framing();
  expect(auto.count).toBeGreaterThan(1);
  expect(auto.inside).toBe(true);
  expect(auto.fill).toBeGreaterThan(0.6);

  await page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.zoomIn({ duration: 0 }));
  await page.locator('#view-record .iconbtn[title="全览轨迹"]').click();
  await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
  const manual = await framing();
  expect(manual.inside).toBe(true);
  expect(manual.fill).toBeGreaterThan(0.6);
});

test('saved track redraw keeps an exact waypoint on the line after overview and zoom changes', async ({ page }) => {
  let tripId: string | null = null;
  await blockExternal(page);
  await openDemo(page);
  try {
    tripId = await page.evaluate(async () => {
      const { createTrip, addSegment, appendPoints, addWaypoint } = await import('/src/core/store.ts');
      const trip = await createTrip({
        name: '轨迹节点对齐回归行程', activity: 'hike', status: 'finished', createdAt: Date.now()
      });
      const segment = await addSegment(trip.id);
      const points = Array.from({ length: 401 }, (_, index) => ({
        lon: 121.4737 + index * 0.0001 + (index % 2 ? 0.00035 : -0.00035),
        lat: 31.2304 + index * 0.00008 + (index % 2 ? 0.00045 : -0.00045),
        alt: 20 + index / 100,
        t: Date.now() + index * 1000
      }));
      await appendPoints(segment.id, trip.id, points);
      const waypointPoint = points[137];
      await addWaypoint({
        tripId: trip.id,
        lon: waypointPoint.lon,
        lat: waypointPoint.lat,
        type: 'custom',
        name: '精确对齐节点'
      });
      return trip.id;
    });

    await gotoTab(page, 'record');
    await page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.zoomTo(9, { duration: 0 }));
    await gotoTab(page, 'trips');
    await page.locator('.trip-detail-back').click();
    const tripItem = page.locator('.trip-item').filter({ hasText: '轨迹节点对齐回归行程' });
    await tripItem.click();
    await page.locator('#trip-detail').getByRole('button', { name: '在地图查看' }).click();
    await expect(page.locator('.view-trip-bar')).toBeVisible();

    const alignment = () => page.evaluate(async () => {
      const { toDisplay } = await import('/src/core/coords.ts');
      const track = window.__lt.shell.getViews().record.getMap();
      const waypoint = track.waypoints.find((point: any) => point.name === '精确对齐节点');
      const [lon, lat] = toDisplay(waypoint.lon, waypoint.lat, track.coordSystem);
      const point = track.map.project([lon, lat]);
      const source = track.map.getSource('track').serialize();
      const coordinates = source.data.features.flatMap((feature: any) => feature.geometry?.coordinates || []);
      let distance = Infinity;
      for (let index = 1; index < coordinates.length; index++) {
        const start = track.map.project(coordinates[index - 1]);
        const end = track.map.project(coordinates[index]);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const lengthSquared = dx * dx + dy * dy;
        const amount = lengthSquared
          ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared))
          : 0;
        distance = Math.min(distance, Math.hypot(point.x - start.x - amount * dx, point.y - start.y - amount * dy));
      }
      const marker = track.wpMarkers.get(waypoint.id);
      const markerLngLat = marker.getLngLat();
      const markerRect = marker.getElement().getBoundingClientRect();
      const mapRect = track.container.getBoundingClientRect();
      const visualCenterOffset = Math.hypot(
        markerRect.left + markerRect.width / 2 - mapRect.left - point.x,
        markerRect.top + markerRect.height / 2 - mapRect.top - point.y
      );
      return {
        count: coordinates.length,
        distance,
        visualCenterOffset,
        containsExact: coordinates.some((coordinate: any) =>
          Math.abs(coordinate[0] - lon) < 1e-8 && Math.abs(coordinate[1] - lat) < 1e-8),
        markerDistance: Math.hypot(markerLngLat.lng - lon, markerLngLat.lat - lat)
      };
    });

    await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
    await expect.poll(async () => (await alignment()).distance).toBeLessThanOrEqual(2.5);
    expect((await alignment()).count).toBeGreaterThan(1);
    expect((await alignment()).markerDistance).toBeLessThan(1e-8);
    expect((await alignment()).visualCenterOffset).toBeLessThan(0.75);

    await page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.zoomTo(16, { duration: 0 }));
    await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
    await expect.poll(async () => (await alignment()).count).toBe(401);
    expect((await alignment()).containsExact).toBe(true);
    expect((await alignment()).distance).toBeLessThanOrEqual(0.1);
    expect((await alignment()).visualCenterOffset).toBeLessThan(0.75);

    await page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.zoomTo(9, { duration: 0 }));
    await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
    await expect.poll(async () => (await alignment()).count).toBeLessThan(401);
    await page.locator('#view-record .iconbtn[title="全览轨迹"]').click();
    await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(false);
    await expect.poll(async () => (await alignment()).distance).toBeLessThanOrEqual(2.5);
    expect((await alignment()).visualCenterOffset).toBeLessThan(0.75);
  } finally {
    if (tripId) await page.evaluate(async (id) => {
      await window.__lt.store.deleteTrip(id);
    }, tripId);
  }
});

test('editing is limited to a finished trip map view and supports undo redo', async ({ page }) => {
  let tripId: string | null = null;
  await blockExternal(page);
  await openDemo(page);
  try {
    tripId = await page.evaluate(async () => {
      const trip = await window.__lt.store.createTrip({
        name: '编辑模式回归行程', activity: 'hike', status: 'finished', createdAt: Date.now()
      });
      return trip.id;
    });

    await gotoTab(page, 'record');
    const editButton = page.locator('.iconbtn[aria-label="编辑模式"]');
    await expect(editButton).toBeDisabled();
    await expect(editButton).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.iconbtn[title="地图工具"]')).toHaveCount(0);
    await expect(page.locator('.modal-backdrop')).toHaveCount(0);
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeHidden();
    await expect(page.locator('.iconbtn[aria-label="重做"]')).toBeHidden();
    expect(await page.locator('.map-tools .iconbtn').evaluateAll((nodes) => nodes.slice(-4).map((node) =>
      node.getAttribute('aria-label') || node.getAttribute('title')))).toEqual(['OLED 口袋锁', '编辑模式', '撤销', '重做']);

    await gotoTab(page, 'trips');
    await page.locator('.trip-detail-back').click();
    await expect(page.locator('#trip-detail')).toBeHidden();
    const tripItem = page.locator('.trip-item').filter({ hasText: '编辑模式回归行程' });
    await tripItem.click();
    await page.locator('#trip-detail').getByRole('button', { name: '在地图查看' }).click();
    await expect(page.locator('.view-trip-bar')).toBeVisible();
    await expect(editButton).toBeEnabled();
    await expect(editButton).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeHidden();
    await editButton.click();
    await expect(editButton).toHaveAttribute('aria-pressed', 'true');
    await expect(editButton).toHaveClass(/active/);
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeVisible();
    await expect(page.locator('.iconbtn[aria-label="重做"]')).toBeVisible();
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeDisabled();
    await expect(page.locator('.iconbtn[aria-label="重做"]')).toBeDisabled();

    const mapBox = await page.locator('#map-container').boundingBox();
    expect(mapBox).not.toBeNull();
    await page.mouse.click(mapBox!.x + 150, mapBox!.y + 320);
    const waypointDialog = page.locator('.modal-backdrop').filter({ hasText: '添加节点' });
    await expect(waypointDialog).toBeVisible();
    await waypointDialog.locator('input').first().fill('撤销测试节点');
    await waypointDialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeEnabled();
    const countWaypoints = () => page.evaluate(async (id) => {
      const points = await window.__lt.store.db.waypoints.toArray();
      return points.filter((point: any) => point.tripId === id).length;
    }, tripId);
    await expect.poll(countWaypoints).toBe(1);
    await expect.poll(() => page.evaluate(() => {
      const view = window.__lt.shell.getViews().record;
      return view.getMap().waypoints.filter((point: any) => point.name === '撤销测试节点').length;
    })).toBe(1);

    await page.locator('.iconbtn[aria-label="撤销"]').click();
    await expect.poll(countWaypoints).toBe(0);
    await expect(page.locator('.iconbtn[aria-label="重做"]')).toBeEnabled();
    await expect.poll(() => page.evaluate(() => window.__lt.shell.getViews().record.getMap().waypoints.length)).toBe(0);
    await page.locator('.iconbtn[aria-label="重做"]').click();
    await expect.poll(countWaypoints).toBe(1);
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeEnabled();

    await page.locator('.view-trip-bar button').click();
    await expect(page.locator('.view-trip-bar')).toBeHidden();
    await expect(page.locator('.iconbtn[aria-label="撤销"]')).toBeHidden();
    await expect(page.locator('.iconbtn[aria-label="重做"]')).toBeHidden();
    await expect(editButton).toBeDisabled();
    await expect(editButton).toHaveAttribute('aria-pressed', 'false');
  } finally {
    if (tripId) await page.evaluate(async (id) => {
      await window.__lt.store.deleteTrip(id);
    }, tripId);
  }
});

test('current location marker stays centered on its accuracy circle across zooms and basemaps', async ({ page }) => {
  await blockExternal(page);
  await page.goto('/?demo=1&offline=1');
  await page.waitForFunction(() => !!window.__lt?.shell?.getViews?.().record?.getMap?.().map);
  await expect(page.locator('#trip-detail.active')).toBeVisible({ timeout: 30_000 });
  await page.locator('.tabbar button[data-tab="record"]').click();
  await expect(page.locator('#view-record.active')).toBeVisible();
  await expect(page.locator('#view-trips.active')).toHaveCount(0);
  await page.evaluate(async () => {
    const settings = await import('/src/core/settings.ts');
    settings.set('tiandituAppKey', 'test-app-key');
  });

  const samples: Array<{ basemapId: string; zoom: number; markerOffset: number; circleOffset: number; scale: string }> = [];
  for (const basemapId of ['amap-vec', 'tianditu-vec']) {
    await page.evaluate((id) => window.__lt.shell.getViews().record.getMap().setBasemap(id), basemapId);
    await expect.poll(() => page.evaluate(() => {
      const track = window.__lt.shell.getViews().record.getMap();
      return track.map.isStyleLoaded() && !!track.map.getSource('pos');
    })).toBe(true);
    await page.evaluate(async () => {
      const { toDisplay } = await import('/src/core/coords.ts');
      const track = window.__lt.shell.getViews().record.getMap();
      track.updatePosition(30.1, 120.1, 25, null);
      track.map.jumpTo({ center: toDisplay(120.1, 30.1, track.coordSystem) });
    });
    for (const zoom of [10, 16, 19]) {
      await page.evaluate((value) => window.__lt.shell.getViews().record.getMap().map.zoomTo(value, { duration: 0 }), zoom);
      await expect.poll(() => page.evaluate(() => !window.__lt.shell.getViews().record.getMap().map.isMoving())).toBe(true);
      await page.waitForTimeout(180);
      samples.push(await page.evaluate(async ({ basemapId, zoom }) => {
        const { toDisplay } = await import('/src/core/coords.ts');
        const track = window.__lt.shell.getViews().record.getMap();
        const [lon, lat] = toDisplay(120.1, 30.1, track.coordSystem);
        const point = track.map.project([lon, lat]);
        const markerRect = track.posMarker.getElement().getBoundingClientRect();
        const mapRect = track.container.getBoundingClientRect();
        const ring = track.map.getSource('pos').serialize().data.features[0].geometry.coordinates[0].slice(0, -1);
        const center = ring.reduce((sum: number[], coordinate: number[]) => [sum[0] + coordinate[0], sum[1] + coordinate[1]], [0, 0])
          .map((value: number) => value / ring.length);
        const circlePoint = track.map.project(center);
        return {
          basemapId,
          zoom,
          markerOffset: Math.hypot(
            markerRect.left + markerRect.width / 2 - mapRect.left - point.x,
            markerRect.top + markerRect.height / 2 - mapRect.top - point.y
          ),
          circleOffset: Math.hypot(circlePoint.x - point.x, circlePoint.y - point.y),
          scale: getComputedStyle(track.posMarker.getElement()).scale
        };
      }, { basemapId, zoom }));
    }
  }

  for (const sample of samples) {
    expect(sample.scale).toBe('none');
    expect(sample.markerOffset, `${sample.basemapId} zoom ${sample.zoom}`).toBeLessThan(0.75);
    expect(sample.circleOffset, `${sample.basemapId} zoom ${sample.zoom}`).toBeLessThan(0.75);
  }
});
