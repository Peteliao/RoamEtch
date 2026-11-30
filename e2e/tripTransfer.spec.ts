import { expect, test, type Browser, type Page } from '@playwright/test';
import { blockExternal, openSettingsCategory } from './utils';

async function waitForApp(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__lt))).toBe(true);
}

async function seedTrips(page: Page) {
  await blockExternal(page);
  await page.goto('/');
  await waitForApp(page);
  return page.evaluate(async () => {
    const { store } = (window as any).__lt;
    await store.eraseAll();
    const { set } = await import('/src/core/settings.ts');
    set('language', 'zh');
    set('syncDeviceName', '发送手机');
    const ids: string[] = [];
    for (const [index, name] of ['喷泉传输甲', '喷泉传输乙'].entries()) {
      const start = Date.UTC(2026, 10, 20 + index, 9);
      const trip = await store.createTrip({ name, activity: 'hike', status: 'finished', createdAt: start, hasTime: true });
      const segment = await store.addSegment(trip.id, start);
      await store.appendPoints(segment.id, trip.id, [
        { lat: 30 + index * 0.02, lon: 120, alt: 40 + index, t: start },
        { lat: 30.004 + index * 0.02, lon: 120.004, alt: 48 + index, t: start + 120_000 },
        { lat: 30.008 + index * 0.02, lon: 120.008, alt: 55 + index, t: start + 240_000 }
      ]);
      await store.addWaypoint({ tripId: trip.id, name: `节点 ${index + 1}`, lat: 30.004, lon: 120.004, time: start + 60_000 });
      if (index === 0) {
        const photo = await store.addWaypoint({
          tripId: trip.id, type: 'photo', name: '照片节点', lat: 30.006, lon: 120.006, time: start + 90_000
        });
        const media = await store.addMedia({
          tripId: trip.id, blob: new Blob(['private-media'], { type: 'text/plain' }),
          thumb: new Blob(['private-thumb'], { type: 'text/plain' }), width: 1, height: 1
        });
        await store.updateWaypoint(photo.id, { mediaIds: [media.id] });
      }
      await store.updateTrip(trip.id, {
        tags: [`标签${index + 1}`], customMetadata: { source: 'fountain-e2e' }
      }, { touch: false });
      ids.push(trip.id);
    }
    return ids;
  });
}

async function navigateTrips(page: Page) {
  await page.evaluate(() => (window as any).__lt.shell.navigate('trips'));
  await expect(page.locator('#view-trips')).toBeVisible();
}

async function createReceiver(browser: Browser, options: { denyCamera?: boolean } = {}) {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:5199',
    locale: 'zh-CN',
    viewport: { width: 430, height: 932 },
    permissions: ['camera']
  });
  const page = await context.newPage();
  await blockExternal(page);
  await page.goto('/');
  await waitForApp(page);
  await page.evaluate(async ({ denyCamera }) => {
    const { store } = (window as any).__lt;
    await store.eraseAll();
    const { set } = await import('/src/core/settings.ts');
    set('language', 'zh');
    if (denyCamera) {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        configurable: true,
        value: async () => { throw new DOMException('denied', 'NotAllowedError'); }
      });
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 722;
    canvas.height = 722;
    canvas.style.cssText = 'position:fixed;left:-10000px;top:0;width:722px;height:722px;';
    document.body.append(canvas);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let heartbeat = false;
    window.setInterval(() => {
      heartbeat = !heartbeat;
      ctx.fillStyle = heartbeat ? '#fefefe' : '#ffffff';
      ctx.fillRect(0, 0, 1, 1);
    }, 50);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => canvas.captureStream(20)
    });
    (window as any).__drawTransferFrame = async (dataUrl: string) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, 1, 1, 720, 720);
      await new Promise(resolve => setTimeout(resolve, 240));
    };
  }, options);
  await navigateTrips(page);
  return { context, page };
}

async function startFrameRelay(sender: Page, receiver: Page) {
  const state = { offered: 0, dropped: 0, busy: false, stopped: false };
  await sender.exposeFunction('__relayTransferFrame', async (dataUrl: string) => {
    if (state.stopped || state.busy) return;
    state.busy = true;
    try {
      const index = state.offered++;
      if (index % 3 === 1) {
        state.dropped++;
        return;
      }
      await receiver.evaluate(async (frame) => {
        await (window as any).__drawTransferFrame(frame);
      }, dataUrl);
    } finally {
      state.busy = false;
    }
  });
  await sender.evaluate(() => {
    const w = window as any;
    w.__transferRelayLast = '';
    w.__transferRelayTimer = window.setInterval(() => {
      const canvas = document.querySelector('.trip-transfer-qr') as HTMLCanvasElement | null;
      if (!canvas || canvas.hidden) return;
      const frame = canvas.toDataURL('image/png');
      if (frame === w.__transferRelayLast) return;
      w.__transferRelayLast = frame;
      void w.__relayTransferFrame(frame);
    }, 60);
  });
  return {
    state,
    stop: async () => {
      state.stopped = true;
      await sender.evaluate(() => window.clearInterval((window as any).__transferRelayTimer));
      await expect.poll(() => state.busy).toBe(false);
    }
  };
}

async function openReceiverScanner(page: Page) {
  await page.getByRole('button', { name: '扫码接收', exact: true }).click();
  await expect(page.locator('.qr-scan-overlay')).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const status = document.querySelector('.qr-scan-status') as HTMLElement;
    return status.hidden || status.textContent !== '正在启动相机…';
  })).toBe(true);
}

async function waitForImportPreview(page: Page) {
  const dialog = page.getByRole('dialog', { name: '接收行程数据' });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.locator('.m-foot .btn.primary')).toBeEnabled();
}

test('trips send and continuously receive dropped fountain frames without media', async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  const [firstId, secondId] = await seedTrips(page);
  // Keep the simulated camera active while Playwright inspects the sender tab.
  const receiverBrowser = await browser.browserType().launch({
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows'
    ]
  });
  const receiver = await createReceiver(receiverBrowser);
  try {
    await navigateTrips(page);
    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('button', { name: /喷泉码发送/ }).click();
    const selectDialog = page.getByRole('dialog', { name: '选择要发送的行程' });
    await expect(selectDialog.locator('.trip-transfer-pick')).toHaveCount(2);
    await selectDialog.getByRole('button', { name: '全不选', exact: true }).click();
    await expect(selectDialog.getByRole('button', { name: '生成喷泉码' })).toBeDisabled();
    await expect(selectDialog.locator('input[type="checkbox"]:checked')).toHaveCount(0);
    await selectDialog.getByRole('button', { name: '全选', exact: true }).click();
    await expect(selectDialog.locator('input[type="checkbox"]:checked')).toHaveCount(2);
    await selectDialog.locator('input[type="checkbox"]').first().uncheck();
    await expect(selectDialog.getByText('已选 1 条', { exact: true })).toBeVisible();
    await selectDialog.locator('input[type="checkbox"]').first().check();

    await openReceiverScanner(receiver.page);
    const relay = await startFrameRelay(page, receiver.page);
    try {
      await selectDialog.getByRole('button', { name: '生成喷泉码' }).click();
      const qr = page.locator('.trip-transfer-qr');
      await expect(qr).toBeVisible();
      await expect(page.locator('.trip-transfer-sender .sync-status')).toContainText('正在循环发送');
      await expect(page.locator('.trip-transfer-sender .sync-status')).not.toContainText('正在压缩');
      await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
      await testInfo.attach('fountain-sender', { body: await page.screenshot(), contentType: 'image/png' });
      await page.getByRole('button', { name: '暂停', exact: true }).click();
      await expect(page.getByText('已暂停，接收端可继续等待')).toBeVisible();
      const pausedFrame = await qr.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
      await page.waitForTimeout(450);
      expect(await qr.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).toBe(pausedFrame);
      await page.getByRole('button', { name: '继续', exact: true }).click();
      await expect.poll(() => qr.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(pausedFrame);

      await waitForImportPreview(receiver.page);
      expect(relay.state.dropped).toBeGreaterThan(0);
      await testInfo.attach('fountain-receiver', { body: await receiver.page.screenshot(), contentType: 'image/png' });
      await expect(receiver.page.locator('.trip-transfer-list')).toContainText('喷泉传输甲');
      await expect(receiver.page.locator('.trip-transfer-list')).toContainText('喷泉传输乙');
      await receiver.page.locator('.trip-transfer-pick input').first().uncheck();
      await expect(receiver.page.getByRole('button', { name: '导入 1 条行程' })).toBeVisible();
      await receiver.page.locator('.trip-transfer-pick input').first().check();
      await receiver.page.getByRole('button', { name: '导入 2 条行程' }).click();
      await expect(receiver.page.getByText(/已导入 2 条/).first()).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => receiver.page.evaluate(async (ids) => {
        const db = (window as any).__lt.store.db;
        const trips = await db.trips.bulkGet(ids);
        const chunks = await db.trackChunks.where('tripId').anyOf(ids).toArray();
        const waypoints = await db.waypoints.where('tripId').anyOf(ids).toArray();
        return {
          names: trips.filter(Boolean).map((trip: any) => trip.name).sort(),
          points: chunks.reduce((sum: number, chunk: any) => sum + chunk.points.length, 0),
          waypoints: waypoints.length,
          media: await db.media.where('tripId').anyOf(ids).count(),
          tags: trips.filter(Boolean).map((trip: any) => trip.tags).flat().sort(),
          metadata: trips.every((trip: any) => trip?.customMetadata?.source === 'fountain-e2e'),
          mediaFree: waypoints.every((waypoint: any) => !waypoint.mediaIds?.length),
          photoConverted: waypoints.some((waypoint: any) => waypoint.name === '照片节点' && waypoint.type === 'custom')
        };
      }, [firstId, secondId])).toEqual({
        names: ['喷泉传输乙', '喷泉传输甲'], points: 6, waypoints: 3, media: 0,
        tags: ['标签1', '标签2'], metadata: true, mediaFree: true, photoConverted: true
      });
      await navigateTrips(receiver.page);
      await expect(receiver.page.locator('#view-trips')).toContainText('喷泉传输甲');
      await expect(receiver.page.locator('#view-trips')).toContainText('喷泉传输乙');
      expect(await receiver.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await openReceiverScanner(receiver.page);
      await waitForImportPreview(receiver.page);
      await expect(receiver.page.locator('.trip-transfer-conflict')).toContainText('发现 2 条同 ID 行程');
      await expect(receiver.page.locator('.trip-transfer-copy-option input')).not.toBeChecked();
      await receiver.page.getByRole('button', { name: '导入 2 条行程' }).click();
      await expect(receiver.page.getByText(/已跳过 2 条/).first()).toBeVisible({ timeout: 15_000 });
      expect(await receiver.page.evaluate(() => (window as any).__lt.store.db.trips.count())).toBe(2);

      await openReceiverScanner(receiver.page);
      await waitForImportPreview(receiver.page);
      await receiver.page.locator('.trip-transfer-copy-option input').check();
      await receiver.page.getByRole('button', { name: '导入 2 条行程' }).click();
      await expect(receiver.page.getByText(/已复制 2 条/).first()).toBeVisible({ timeout: 15_000 });
      const copiedNames = await receiver.page.evaluate(async () => {
        const rows = await (window as any).__lt.store.db.trips.toArray();
        return rows.map((row: any) => row.name).sort();
      });
      expect(copiedNames).toHaveLength(4);
      expect(copiedNames).toEqual(expect.arrayContaining([
        '喷泉传输甲', '喷泉传输乙', '喷泉传输甲（副本）', '喷泉传输乙（副本）'
      ]));
    } finally {
      await relay.stop();
    }

    await page.getByRole('dialog', { name: '发送行程数据' }).locator('.m-foot').getByRole('button', { name: '关闭', exact: true }).click();
    await expect.poll(() => page.evaluate(async (ids) => {
      const db = (window as any).__lt.store.db;
      const waypoints = await db.waypoints.where('tripId').anyOf(ids).toArray();
      return {
        trips: (await db.trips.bulkGet(ids)).filter(Boolean).length,
        media: await db.media.where('tripId').anyOf(ids).count(),
        photoType: waypoints.find((waypoint: any) => waypoint.name === '照片节点')?.type
      };
    }, [firstId, secondId])).toEqual({ trips: 2, media: 1, photoType: 'photo' });
  } finally {
    await receiver.context.close();
    await receiverBrowser.close();
  }
});

test('single-trip send and settings offline entry are available', async ({ page }) => {
  const [tripId] = await seedTrips(page);
  await page.evaluate((id) => (window as any).__lt.shell.navigate('trips', { detail: true, tripId: id, section: 'overview' }), tripId);
  await expect(page.locator('.trip-detail-title')).toHaveText('喷泉传输甲');
  await page.locator('.trip-detail-actions').getByRole('button', { name: '发送此行程' }).click();
  const selectDialog = page.getByRole('dialog', { name: '选择要发送的行程' });
  await expect(selectDialog.locator('input[type="checkbox"]:checked')).toHaveCount(1);
  await expect(selectDialog.locator('.trip-transfer-pick')).toHaveCount(2);
  await selectDialog.getByRole('button', { name: '取消', exact: true }).click();

  await page.evaluate(() => (window as any).__lt.shell.navigate('settings'));
  await openSettingsCategory(page, 'sync');
  const offline = page.locator('.sync-offline');
  await expect(offline).toContainText('离线喷泉码传输');
  await expect(offline).toContainText('不包含照片或视频');
  await expect(offline.getByRole('button', { name: '喷泉码发送', exact: true })).toBeVisible();
  await expect(offline.getByRole('button', { name: '扫码接收', exact: true })).toBeVisible();
});

test('receiver explains denied camera permission and offers retry', async ({ browser }) => {
  const receiver = await createReceiver(browser, { denyCamera: true });
  try {
    await receiver.page.getByRole('button', { name: '扫码接收', exact: true }).click();
    await expect(receiver.page.locator('.qr-scan-overlay')).toBeVisible();
    await expect(receiver.page.locator('.qr-scan-status')).toHaveText('相机权限未开启，请允许后重试');
    await expect(receiver.page.getByRole('button', { name: '重试', exact: true })).toBeVisible();
    await receiver.page.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(receiver.page.locator('.qr-scan-overlay')).toHaveCount(0);
  } finally {
    await receiver.context.close();
  }
});
