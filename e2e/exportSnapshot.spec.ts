import { test, expect } from '@playwright/test';
import { blockExternal, gotoTripSection } from './utils';

const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

test('new node text and photo export without reselecting the trip and reach video cards', async ({ page }) => {
  await blockExternal(page);
  await page.goto('/?sim=1');
  await expect(page.locator('#view-record.active')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.__lt.recorder.rec.live?.pointCount || 0)).toBeGreaterThanOrEqual(2);

  const tripId = await page.evaluate(() => window.__lt.recorder.rec.tripId);
  await page.locator('.rec-btn.node').click();
  await page.locator('.sheet-row').filter({ hasText: '添加节点' }).click();
  const editor = page.locator('.modal-backdrop .modal');
  await expect(editor).toBeVisible();
  await editor.locator('.m-body input[type="text"]').fill('节点文字验收');
  await editor.locator('.m-body textarea').fill('节点描述验收');
  const chooser = page.waitForEvent('filechooser');
  await editor.getByRole('button', { name: '选择图片（可多选）', exact: true }).click();
  await (await chooser).setFiles({ name: 'export-node.png', mimeType: 'image/png', buffer: ONE_PX_PNG });
  await expect(editor.locator('.photo-strip .ph')).toHaveCount(1);
  await editor.locator('.m-foot .btn.primary').click();
  await expect(editor).toBeHidden();

  await expect.poll(() => page.evaluate(async (id) => {
    const waypoints = await window.__lt.store.db.waypoints.where('tripId').equals(id).toArray();
    const node = waypoints.find((wp: any) => wp.name === '节点文字验收');
    const media = node ? await window.__lt.store.db.media.bulkGet(node.mediaIds) : [];
    return { name: node?.name, type: node?.type, desc: node?.desc, photos: media.filter(Boolean).length };
  }, tripId)).toEqual({ name: '节点文字验收', type: 'route', desc: '节点描述验收', photos: 1 });

  await page.locator('.rec-btn.stop').click();
  const result = page.locator('.record-result-sheet');
  await expect(result).toBeVisible();
  await result.locator('input[type="text"]').fill('节点文字验收行程');
  await result.locator('[data-result-action="analysis"]').click();
  await expect(page.locator('#view-trips.active')).toBeVisible();
  await expect(page.locator('#trip-detail.active')).toBeVisible();
  await expect(page.locator('.trip-detail-title')).toHaveText('节点文字验收行程');
  await expect(page.locator('.trip-detail-select')).toHaveValue(tripId!);

  await gotoTripSection(page, 'share');
  const exportView = page.locator('#view-export');
  await expect(exportView.locator('select').first()).toHaveValue(tripId!);
  await exportView.locator('.privacy-adjust').click();
  const radius = exportView.locator('input[type="number"]');
  await radius.fill('0');
  await radius.press('Tab');
  const privacyCard = exportView.locator('.card').filter({ hasText: '隐私脱敏' });
  await privacyCard.locator('.switch').last().click();

  const posterCard = exportView.locator('.card').filter({ hasText: '图片海报' });
  await posterCard.getByRole('button', { name: '生成', exact: true }).click();
  const poster = posterCard.locator('.poster-preview img');
  await expect(poster).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => poster.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(1080);

  await page.evaluate(() => {
    const probe = { profileYs: [] as number[], brandYs: [] as number[] };
    (window as any).__posterDrawProbe = probe;
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      const value = String(text);
      if (this.canvas.width === 1080 && this.canvas.height === 1080) {
        if (value.includes('海拔') || value.includes('速度')) probe.profileYs.push(y);
        if (value === '漫游有迹，刻入舆图' || value === '数据归己，不寄云端') probe.brandYs.push(y);
      }
      return maxWidth === undefined ? fillText.call(this, text, x, y) : fillText.call(this, text, x, y, maxWidth);
    };
  });
  const expectSquareProfileClearOfBrand = async () => {
    await expect.poll(() => page.evaluate(() => {
      const probe = (window as any).__posterDrawProbe;
      return probe.profileYs.length > 0 && probe.brandYs.length > 0;
    })).toBe(true);
    const gap = await page.evaluate(() => {
      const probe = (window as any).__posterDrawProbe;
      return Math.min(...probe.brandYs) - Math.max(...probe.profileYs);
    });
    expect(gap).toBeGreaterThan(10);
  };

  await posterCard.locator('.card-line .seg-toggle button').nth(1).click();
  await page.evaluate(() => {
    (window as any).__posterDrawProbe.profileYs = [];
    (window as any).__posterDrawProbe.brandYs = [];
  });
  await posterCard.getByRole('button', { name: '生成', exact: true }).click();
  await expect(poster).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => poster.evaluate((img) => (img as HTMLImageElement).naturalHeight)).toBe(1080);
  await expectSquareProfileClearOfBrand();

  await posterCard.locator('details.share-style > summary').click();
  await exportView.locator('.style-layout').getByRole('button', { name: '地图叠加', exact: true }).click();
  await page.evaluate(() => {
    (window as any).__posterDrawProbe.profileYs = [];
    (window as any).__posterDrawProbe.brandYs = [];
  });
  await posterCard.getByRole('button', { name: '生成', exact: true }).click();
  await expect(poster).toBeVisible({ timeout: 60_000 });
  await expectSquareProfileClearOfBrand();

  await page.evaluate(() => {
    const probe = { title: 0, desc: 0, photoDraws: 0 };
    (window as any).__exportDrawProbe = probe;
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      if (this.canvas.width === 1080 && this.canvas.height === 1920) {
        if (String(text).includes('节点文字验收')) probe.title++;
        if (String(text).includes('节点描述验收')) probe.desc++;
      }
      return maxWidth === undefined ? fillText.call(this, text, x, y) : fillText.call(this, text, x, y, maxWidth);
    };
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: any[]) {
      if (this.canvas.width === 1080 && this.canvas.height === 1920 && args.length === 9) probe.photoDraws++;
      return (drawImage as any).apply(this, args);
    };
  });

  const videoCard = exportView.locator('.card').filter({ hasText: '视频回顾' });
  await expect(videoCard.locator('.seg-toggle button')).toHaveCount(4);
  await expect(videoCard.locator('.seg-toggle button').last()).toHaveText('智能');
  await videoCard.locator('.seg-toggle button').first().click();
  await videoCard.getByRole('button', { name: '生成', exact: true }).click();
  await expect(videoCard.locator('video')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.title)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.desc)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.photoDraws)).toBeGreaterThan(0);

  const video = videoCard.locator('video');
  const fixedSrc = await video.evaluate((node) => node.currentSrc);
  await page.evaluate(() => {
    const probe = (window as any).__exportDrawProbe;
    probe.title = 0;
    probe.desc = 0;
    probe.photoDraws = 0;
  });
  await videoCard.locator('.seg-toggle button').last().click();
  await videoCard.getByRole('button', { name: '生成', exact: true }).click();
  await expect.poll(() => video.evaluate((node) => node.currentSrc), { timeout: 90_000 }).not.toBe(fixedSrc);
  await expect.poll(() => video.evaluate((node) => node.duration)).toBeGreaterThan(24);
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.title)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.desc)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__exportDrawProbe.photoDraws)).toBeGreaterThan(0);
});

test('Tianditu share exports fall back cleanly when map tiles are unavailable', async ({ page }) => {
  await blockExternal(page);
  await page.goto('/?demo=1');
  await page.waitForFunction(() => !!window.__lt);

  const result = await page.evaluate(async () => {
    const settings = await import('/src/core/settings.ts');
    settings.set('tiandituAppKey', 'test-app-key');
    const { generatePoster } = await import('/src/core/poster.ts');
    const { generateTrackVideo } = await import('/src/core/trackVideo.ts');
    const full = {
      trip: { id: 'tianditu-share', name: '天地图分享', activity: 'hike', createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 },
      segments: [{
        id: 'tianditu-share-segment',
        points: [
          { lon: 120.1, lat: 30.1, t: 1_700_000_000_000 },
          { lon: 120.2, lat: 30.2, t: 1_700_000_005_000 },
          { lon: 120.3, lat: 30.3, t: 1_700_000_010_000 }
        ]
      }],
      waypoints: [],
      media: []
    };
    const privacy = { radius: 0, mode: 'all' as const, offset: false, hideSensitive: true };
    const poster = await generatePoster(full, { basemapId: 'tianditu-vec', privacy });
    const video = await generateTrackVideo(full, { basemapId: 'tianditu-vec', privacy, seconds: 10, music: 'random' });
    return {
      poster: { type: poster.blob?.type, size: poster.blob?.size, vector: poster.usedVectorFallback, width: poster.canvas.width, height: poster.canvas.height },
      video: { type: video.mime, size: video.blob?.size, vector: video.usedVectorFallback, width: video.width, height: video.height }
    };
  });

  expect(result.poster).toMatchObject({ type: 'image/png', vector: true, width: 1080, height: 1920 });
  expect(result.poster.size).toBeGreaterThan(0);
  expect(result.video).toMatchObject({ type: 'video/mp4', vector: true, width: 1080, height: 1920 });
  expect(result.video.size).toBeGreaterThan(0);
});
