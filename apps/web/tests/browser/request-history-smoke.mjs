import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const API_ORIGINS = [
  'http://127.0.0.1:5011',
  'https://mytube-extract-api.codeliners.cc',
];
const VIDEO_ID = '4f8f82b3-cf37-4e31-9d56-d27eb526a922';
const VIDEO_OTHER_ID = '11111111-1111-4111-8111-111111111111';
const LONG_VIDEO_ID = '33333333-3333-4333-8333-333333333333';
const SUBTITLE_ID = '067b084b-c84a-4574-952f-950cb8fa2157';
const SUBTITLE_OTHER_ID = '22222222-2222-4222-8222-222222222222';
const RECEIPT_PREFIX = 'mytube-extract:job-receipt:v2:';
/** 새 드롭만 거부하고 빈 선택을 유지할 때의 안내. */
const REJECTED_SUBTITLE_DROP_MESSAGE =
  '방금 놓은 파일을 선택하지 않았습니다. mp4, mov, webm 영상 파일만 사용할 수 있습니다.';
/** 새 드롭 거부와 기존 파일 선택 보존을 함께 설명하는 안내. */
const PRESERVED_SUBTITLE_DROP_MESSAGE =
  `${REJECTED_SUBTITLE_DROP_MESSAGE} 기존 파일 선택은 유지됩니다.`;
/** 공통 내비게이션을 실제 route surface마다 확인할 경로. */
const RESPONSIVE_NAVIGATION_ROUTES = [
  '/video',
  '/subtitles',
  '/history',
  '/settings',
];
const outputRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../dist',
);

if (!fs.existsSync(path.join(outputRoot, 'index.html'))) {
  throw new Error(`Web build output is missing: ${outputRoot}`);
}

const staticServer = await createStaticServer(outputRoot);
const browser = await chromium.launch();

try {
  await run('history review late acceptance updates the reopened list', verifyHistoryLateAcceptanceAfterNavigation);
  await run('history review source removal preserves acceptance controls', verifyHistoryAcceptanceAfterSourceRemoval);
  await run('history review undo at capacity matches stored receipts', verifyHistoryUndoAtCapacity);
  await run('history review regular requests retain twenty with session receipts', verifyHistoryRetentionAfterRegularAcceptance);
  await run('subtitle history retry preserves files, modes, drafts and defaults', verifyHistorySubtitleRetry);
  await run('subtitle history retry handles selection, upload and cancellation boundaries', verifyHistorySubtitleBoundaries);
  await run('history retry prunes the oldest deep link after successful storage', verifyHistoryDeepLinkRetention);
  await run('history retry trims session receipts permanently at twenty', verifyHistorySessionRetention);
  await run('history retry failure cancellation and storage boundaries', verifyHistoryRetryBoundaries);
  await run('history video retry preserves drafts and accepts original conditions', verifyHistoryVideoRetry);
  await run('history missing download recovers without restarting the job', verifyHistoryMissingDownload);
  await run('history minimal list exposes actions and keyboard details', verifyHistoryMinimalList);
  await run('subtitle draft keeps the real file independently of video input', verifySubtitleDraftNavigation);
  await run('subtitle draft separates preferences, refresh, and file edits', verifySubtitleDraftPreferences);
  await run('subtitle draft distinguishes accepted recovery and new edits', verifySubtitleAcceptedDraftLifetime);
  await run('subtitle draft protects new input from late acceptance', verifySubtitleLateAcceptanceDraft);
  await run('video draft distinguishes late acceptance from new edits', verifyVideoLateAcceptanceDraft);
  await run('video draft survives menu navigation', verifyVideoDraftNavigation);
  await run('video draft clears accepted sources and survives storage failure', verifyVideoAcceptedDraftLifetime);
  await run('request routes do not restore stored jobs', verifyRequestRoutesDoNotRestore);
  await run('video missing download recovers through its receipt', verifyVideoMissingDownload);
  await run('video actual progress stops readiness after acceptance', verifyVideoActualProgress);
  await run('video next request starts while the first keeps running', verifyVideoNextRequestWhileProcessing);
  await run('video minimal readiness keeps editable input', verifyVideoMinimalReadiness);
  await run('request routes expose worker readiness and guarded refresh', verifyRequestReadinessStatus);
  await run('readiness checks keep request controls in place', verifyReadinessLayoutStability);
  await run('global usage guide disclosure stays accessible', verifyUsageGuideDisclosure);
  await run('desktop route headings share one top rhythm', verifyDesktopRouteHeadingAlignment);
  await run('video request keeps the task flow first across viewports', verifyVideoTaskFirstLayout);
  await run('video in-place success, failure, navigation lock, and download', verifyVideoRequestFlows);
  await run('subtitle request error recovery preserves file and focus', verifySubtitleRequestErrorRecovery);
  await run('video request cancellation restores input and navigation', verifyVideoRequestCancellation);
  await run('receipt storage failure keeps the accepted job history destination', verifyAcceptedJobStorageFallback);
  await run('subtitle in-place success and navigation lock', verifySubtitleRequestFlow);
  await run('subtitle missing download recovers through its receipt', () => verifySubtitleRequestFlow(true));
  await run('subtitle lifecycle states stay distinct across themes and widths', verifySubtitleLifecycleStatusSurfaces);
  await run('subtitle accepting and cancellation surfaces restore focus', verifySubtitleAcceptanceAndCancellationSurfaces);
  await run('subtitle receipt storage failure keeps the accepted job history destination', verifySubtitleReceiptStorageFallback);
  await run('subtitle request cancellation cleans upload and restores file input', verifySubtitleRequestCancellation);
  await run('U/F keys do not move request focus', verifyRequestShortcuts);
  await run('subtitle task-first mobile density and processing choices', verifySubtitleProcessingChoice);
  await run('accessible subtitle file picker keeps one control and all input paths', verifySubtitleFilePicker);
  await run('subtitle drag feedback stays stable and restores the file picker', verifySubtitleDragFeedback);
  await run('invalid subtitle drops preserve the current request target', verifyInvalidSubtitleDropPreservesSelection);
  await run('invalid subtitle drops keep empty selection and recover on valid files', verifyInvalidSubtitleDropWithoutSelection);
  await run('active request status errors stay actionable', verifyActiveRequestStatusErrors);
  await run('active polling stops at terminal status', verifyTerminalPolling);
  await run('network and 5xx retain receipts while 404 removes one', verifyReceiptErrorHandling);
  await run('history deletion offers one eight-second undo', verifyHistoryDeleteUndo);
  await run('history delete and undo surfaces stay responsive', verifyHistoryDeleteUndoResponsiveLayout);
  await run('blocked storage keeps the history item when delete fails', verifyHistoryDeleteStorageFailure);
  await run('blocked storage reports undo restoration failure', verifyHistoryUndoStorageFailure);
  await run('cross-tab delete and re-add stay synchronized', verifyCrossTabStorage);
  await run('blocked localStorage keeps the deep-link item', verifyBlockedStorageFallback);
  await run('failed video and subtitle expose direct retry', verifyRetryRoutes);
  await run('empty history explains both request paths and retention', verifyEmptyHistoryProductModel);
  await run('history keeps video titles and identifies untitled requests', verifyHistoryTitles);
  await run('history replaces the source link with an acquired title before failure', verifyHistoryTitleArrivalDuringProcessing);
  await run('history title links and actions stay usable when text grows', verifyHistoryTitleInteractions);
  await run('populated history stays unclipped with long job details', verifyPopulatedHistoryResponsiveLayout);
  await run('responsive primary navigation stays aligned and unclipped', verifyResponsivePrimaryNavigation);
  await run('common layout supports doubled text and neutral themes', verifyCommonLayoutTextResize);

  console.log(JSON.stringify({ origin: staticServer.origin, status: 'ok' }, null, 2));
} finally {
  await browser.close();
  await staticServer.close();
}

/** 취소 뒤 화면을 다시 연 경우에도 늦은 성공과 저장 실패 접수증을 즉시 표시한다. */
async function verifyHistoryLateAcceptanceAfterNavigation() {
  for (const storageBlocked of [false, true]) {
    /** 이전 화면의 complete 응답을 새 내역 화면에서 해제한다. */
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    /** 실제 complete 요청이 시작된 뒤 취소한다. */
    let completeStarted = false;
    /** 메뉴 이동 중 같은 저장소와 탭 메모리를 사용하는 브라우저. */
    const context = await createContext();
    const { page, assertNoRuntimeErrors } = await createPage(context);
    try {
      await seedReceipts(page, [['subtitle', SUBTITLE_ID, '2026-08-11T00:00:00.000Z']]);
      await page.route('https://upload.example/**', (route) => route.fulfill({ status: 200, body: '', headers: {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"part"',
      } }));
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'failed'));
        if (url.pathname === '/subtitles/uploads') return fulfillJson(route, {
          expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/late.mp4', partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/late' }], uploadId: 'late-upload', uploadToken: 'late-token',
        });
        if (url.pathname === '/subtitles/uploads/complete') {
          completeStarted = true;
          await gate;
          return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'queued'));
        }
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'completed', { fileName: '늦게 접수한 자막.mp4' }));
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/history`);
      /** 실제 파일 선택 이후 기존 완료 통신을 보류한다. */
      const retry = page.getByRole('button', { name: '다시 요청', exact: true });
      await waitForEnabled(retry);
      const chooserPromise = page.waitForEvent('filechooser');
      await retry.click();
      const chooser = await chooserPromise;
      await chooser.setFiles({ name: 'late.mp4', mimeType: 'video/mp4', buffer: Buffer.from('late subtitle') });
      await waitForCondition(async () => completeStarted);
      await page.getByRole('button', { name: '요청 취소', exact: true }).click();
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      await page.getByLabel('YouTube URL').waitFor();
      await page.getByRole('link', { name: '요청 내역', exact: true }).click();
      await page.getByRole('heading', { name: 'sample.mp4', exact: true }).waitFor();
      if (storageBlocked) await page.evaluate(() => {
        Storage.prototype.setItem = () => { throw new DOMException('blocked', 'QuotaExceededError'); };
      });
      release();
      /** 새 화면이 추가 이동 없이 성공을 반영하고 새 항목을 식별한다. */
      const acceptedTitle = page.getByRole('heading', { name: '늦게 접수한 자막.mp4', exact: true });
      await acceptedTitle.waitFor();
      assert.equal(await page.locator('.history-item').count(), 2);
      assert.equal(await receiptCount(page), storageBlocked ? 1 : 2);
      await waitForCondition(async () => acceptedTitle.evaluate((element) => document.activeElement === element));
      if (storageBlocked) await page.getByText(/이 브라우저에 내역을 저장하지 못했습니다/).waitFor();
      assertNoRuntimeErrors();
    } finally { release(); await context.close(); }
  }
}

/** 다른 탭에서 원래 행이 사라져도 접수 안내·취소·실패·성공을 계속 확인한다. */
async function verifyHistoryAcceptanceAfterSourceRemoval() {
  for (const outcome of ['cancel', 'failure', 'success']) {
    /** 원본 삭제 뒤 완료·실패·취소를 확인할 응답 경계. */
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    /** 서버 접수 경계 도달 여부. */
    let completeStarted = false;
    /** 모바일·데스크톱에서 원본 행 제거 후 조작을 검증한다. */
    const width = outcome === 'failure' ? 1280 : outcome === 'success' ? 320 : 390;
    const context = await createContext({ viewport: { width, height: 844 } });
    const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
    const writerPage = await context.newPage();
    try {
      await page.emulateMedia({ colorScheme: outcome === 'cancel' ? 'dark' : 'light' });
      await seedReceipts(page, [['subtitle', SUBTITLE_ID, '2026-08-11T00:00:00.000Z']]);
      await page.route('https://upload.example/**', (route) => route.fulfill({ status: 200, body: '', headers: {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"part"',
      } }));
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'failed'));
        if (url.pathname === '/subtitles/uploads') return fulfillJson(route, {
          expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/detached.mp4', partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/detached' }], uploadId: 'detached-upload', uploadToken: 'detached-token',
        });
        if (url.pathname === '/subtitles/uploads/complete') {
          completeStarted = true;
          await gate;
          return fulfillJson(route, outcome === 'failure' ? {} : subtitleJob(SUBTITLE_OTHER_ID, 'queued'), outcome === 'failure' ? 500 : 200);
        }
        if (url.pathname === '/subtitles/uploads/abort') return fulfillJson(route, {});
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'completed', { fileName: '원본 삭제 후 새 자막.mp4' }));
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/history`);
      await writerPage.goto(`${staticServer.origin}/settings`);
      /** 원본 항목에서 자막 재요청을 시작한다. */
      const retry = page.getByRole('button', { name: '다시 요청', exact: true });
      await waitForEnabled(retry);
      const chooserPromise = page.waitForEvent('filechooser');
      await retry.click();
      const chooser = await chooserPromise;
      await chooser.setFiles({ name: 'detached.mp4', mimeType: 'video/mp4', buffer: Buffer.from('detached subtitle') });
      await waitForCondition(async () => completeStarted);
      await writerPage.evaluate((key) => localStorage.removeItem(key), receiptKey('subtitle', SUBTITLE_ID));
      await waitForHistoryCount(page, 0);
      /** 삭제된 행 대신 목록 위에서 계속 제공하는 접수 조작. */
      const acceptance = page.getByRole('group', { name: '재요청 접수', exact: true });
      const cancel = acceptance.getByRole('button', { name: '요청 취소', exact: true });
      await cancel.waitFor();
      await acceptance.getByText('새 요청을 접수하고 있습니다. 접수 전에는 취소할 수 있습니다.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: '요청 취소', exact: true }).count(), 1);
      assert.equal(await page.getByRole('link', { name: '영상 추출', exact: true }).getAttribute('aria-disabled'), 'true');
      assert.equal(await page.getByText('시작할 작업을 선택하세요.', { exact: true }).count(), 0);
      await waitForCondition(async () => acceptance.evaluate((element) => document.activeElement === element));
      await cancel.scrollIntoViewIfNeeded();
      /** 새 위치에서도 클릭 영역·수평 넘침·하단 탭 가림을 확인한다. */
      const bounds = await cancel.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height,
          hit: element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      assert.ok(bounds.width >= 44 && bounds.height >= 44 && bounds.hit && !bounds.overflow, JSON.stringify(bounds));
      if (process.env.WEB_SMOKE_SCREENSHOTS) await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/history-detached-${outcome}.png`, fullPage: true });
      if (outcome === 'cancel') {
        await cancel.focus();
        await page.keyboard.press('Enter');
        await page.getByText(/접수를 중단했습니다/).waitFor();
        await waitForCondition(async () => page.locator('#history-title').evaluate((element) => document.activeElement === element));
        assert.notEqual(await page.getByRole('link', { name: '영상 추출', exact: true }).getAttribute('aria-disabled'), 'true');
      }
      release();
      if (outcome === 'failure') {
        await acceptance.getByRole('alert').filter({ hasText: '요청을 접수하지 못했습니다.' }).waitFor();
        await waitForCondition(async () => page.locator('#history-title').evaluate((element) => document.activeElement === element));
        assert.equal(await receiptCount(page), 0);
      } else {
        await page.getByRole('heading', { name: '원본 삭제 후 새 자막.mp4', exact: true }).waitFor();
        assert.equal(await page.locator('.history-item').count(), 1);
      }
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)), null);
      assert.notEqual(await page.getByRole('link', { name: '영상 추출', exact: true }).getAttribute('aria-disabled'), 'true');
      assertNoRuntimeErrors();
    } finally { release(); await context.close(); }
  }
}

/** 되돌리기는 다른 내역을 보존하고 다음 새 접수에서만 최신 20건을 정리한다. */
async function verifyHistoryUndoAtCapacity() {
  /** 같은 화면의 삭제·새 접수·복원을 검증하는 브라우저. */
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 복원 직전·직후에 접수할 서로 다른 작업 식별자. */
  const acceptedIds = [VIDEO_OTHER_ID, LONG_VIDEO_ID];
  let creates = 0;
  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-01T00:00:00.000Z'],
      ...Array.from({ length: 19 }, (_, index) => ['video', `88888888-8888-4888-8888-${String(index).padStart(12, '0')}`, `2026-08-${String(index + 2).padStart(2, '0')}T00:00:00.000Z`]),
    ]);
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') return fulfillJson(route, videoJob(acceptedIds[creates++], 'completed'));
      if (url.pathname.startsWith('/downloads/')) {
        /** 요청 시점과 무관하게 유지하는 원래 상태·제목. */
        const id = url.pathname.split('/').at(-1);
        return fulfillJson(route, videoJob(id, acceptedIds.includes(id) ? 'completed' : 'failed', { title: id, sourceUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/history`);
    await page.getByRole('heading', { name: VIDEO_ID, exact: true }).waitFor();
    /** 가장 오래된 요청을 삭제하고 새 접수 뒤 되돌리기를 수행한다. */
    const oldest = page.locator('article').filter({ has: page.getByRole('heading', { name: VIDEO_ID, exact: true }) });
    await oldest.getByRole('button', { name: /상세/ }).click();
    await oldest.getByRole('button', { name: /내역에서 삭제/ }).click();
    const retry = page.getByRole('button', { name: '다시 요청', exact: true }).first();
    await waitForEnabled(retry);
    await retry.click();
    await page.getByRole('heading', { name: VIDEO_OTHER_ID, exact: true }).waitFor();
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).click();
    await page.getByText('영상 요청 내역을 복원했습니다.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.equal(await page.locator('.history-item').count(), 21);
    assert.equal(await receiptCount(page), 21);
    await waitForCondition(async () => page.getByRole('heading', { name: VIDEO_ID, exact: true }).evaluate((element) => document.activeElement === element));
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByLabel('YouTube URL').waitFor();
    await page.getByRole('link', { name: '요청 내역', exact: true }).click();
    await waitForHistoryCount(page, 21);
    // 명시적 복원을 유지한 뒤 다음 새 접수에서는 원래 20건 보존 규칙을 적용한다.
    await waitForEnabled(retry);
    await retry.click();
    await page.getByRole('heading', { name: LONG_VIDEO_ID, exact: true }).waitFor();
    assert.equal(await page.locator('.history-item').count(), 20);
    assert.equal(await receiptCount(page), 20);
    assert.equal(await page.getByRole('heading', { name: VIDEO_ID, exact: true }).count(), 0);
    assertNoRuntimeErrors();
  } finally { await context.close(); }
}

/** 저장 실패 재요청과 일반 추출을 섞어도 같은 최신 20건 보존 규칙을 적용한다. */
async function verifyHistoryRetentionAfterRegularAcceptance() {
  for (const [kind, requestLocation] of [
    ['video', 'same-tab'], ['subtitle', 'same-tab'],
    ['video', 'other-tab'], ['video', 'other-tab-away'],
  ]) {
    const context = await createContext();
    const { page, assertNoRuntimeErrors } = await createPage(context);
    /** 재요청 성공과 일반 추출 성공을 서로 다른 접수증으로 구분한다. */
    let videoCreates = 0;
    const newId = kind === 'video' ? LONG_VIDEO_ID : SUBTITLE_OTHER_ID;
    const secondOldestId = '88888888-8888-4888-8888-000000000000';
    try {
      await seedReceipts(page, [
        ['video', VIDEO_ID, '2026-08-01T00:00:00.000Z'],
        ...Array.from({ length: 19 }, (_, index) => ['video', `88888888-8888-4888-8888-${String(index).padStart(12, '0')}`, `2026-08-${String(index + 2).padStart(2, '0')}T00:00:00.000Z`]),
      ]);
      await context.route('https://upload.example/**', (route) => route.fulfill({ status: 200, body: '', headers: {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"part"',
      } }));
      await routeApi(context, async ({ request, route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === '/downloads' && request.method() === 'POST') {
          return fulfillJson(route, videoJob(videoCreates++ === 0 ? VIDEO_OTHER_ID : LONG_VIDEO_ID, 'completed'));
        }
        if (url.pathname.startsWith('/downloads/')) {
          const id = url.pathname.split('/').at(-1);
          return fulfillJson(route, videoJob(id, [VIDEO_OTHER_ID, LONG_VIDEO_ID].includes(id) ? 'completed' : 'failed', { title: id, sourceUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
        }
        if (url.pathname === '/subtitles/uploads') return fulfillJson(route, {
          expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/retention.mp4', partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/retention' }], uploadId: 'retention-upload', uploadToken: 'retention-token',
        });
        if (url.pathname === '/subtitles/uploads/complete' || url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) {
          return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'completed', { fileName: SUBTITLE_OTHER_ID }));
        }
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/history`);
      await page.evaluate((prefix) => {
        window.originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function blockReceiptWrite(key, value) {
          if (key.startsWith(prefix)) throw new DOMException('blocked', 'QuotaExceededError');
          return window.originalSetItem.call(this, key, value);
        };
      }, RECEIPT_PREFIX);
      const retry = page.getByRole('button', { name: '다시 요청', exact: true }).first();
      await waitForEnabled(retry);
      await retry.click();
      await page.getByRole('heading', { name: VIDEO_OTHER_ID, exact: true }).waitFor();
      assert.equal(await page.locator('.history-item').count(), 20);
      assert.equal(await receiptCount(page), 19);
      await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
      /** 다른 탭의 접수는 내역이 열린 경우와 메뉴를 떠난 경우를 모두 검증한다. */
      const requester = requestLocation === 'same-tab' ? { page, assertNoRuntimeErrors } : await createPage(context);
      if (requestLocation === 'same-tab') {
        await page.getByRole('link', { name: kind === 'video' ? '영상 추출' : '자막 추출', exact: true }).click();
      } else {
        if (requestLocation === 'other-tab-away') {
          await page.getByRole('link', { name: '영상 추출', exact: true }).click();
          await page.getByLabel('YouTube URL').waitFor();
        }
        await requester.page.goto(`${staticServer.origin}/video`);
      }
      if (kind === 'video') {
        await requester.page.getByLabel('YouTube URL').fill('https://youtu.be/dQw4w9WgXcQ');
      } else {
        await requester.page.locator('.subtitle-form').waitFor();
        await requester.page.locator('input[type="file"]').setInputFiles({ name: 'retention.mp4', mimeType: 'video/mp4', buffer: Buffer.from('regular subtitle') });
      }
      const submit = requester.page.getByRole('button', { name: kind === 'video' ? '추출 요청' : '영어 SRT 생성', exact: true });
      await waitForEnabled(submit);
      await submit.click();
      await requester.page.getByRole('heading', { name: kind === 'video' ? '파일이 준비되었습니다' : '영어 자막 파일이 준비되었습니다', exact: true }).waitFor();
      if (requestLocation !== 'other-tab') await page.getByRole('link', { name: '요청 내역', exact: true }).click();
      await page.getByRole('heading', { name: newId, exact: true }).waitFor();
      await page.getByRole('heading', { name: VIDEO_OTHER_ID, exact: true }).waitFor();
      await waitForHistoryCount(page, 20);
      assert.equal(await receiptCount(page), 19);
      assert.equal(await page.getByRole('heading', { name: secondOldestId, exact: true }).count(), 0);
      assert.equal(await page.getByText(/최근 요청과 되돌린 내역/).count(), 0);
      assertNoRuntimeErrors();
      requester.assertNoRuntimeErrors();
    } finally { await context.close(); }
  }
}

/** 정상 저장으로 정리한 가장 오래된 접수증도 딥링크가 되살리지 않는다. */
async function verifyHistoryDeepLinkRetention() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-01T00:00:00.000Z'],
      ...Array.from({ length: 19 }, (_, index) => ['video', `88888888-8888-4888-8888-${String(index).padStart(12, '0')}`, `2026-08-${String(index + 2).padStart(2, '0')}T00:00:00.000Z`]),
    ]);
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'completed'));
      if (url.pathname.startsWith('/downloads/')) {
        const id = url.pathname.split('/').at(-1);
        return fulfillJson(route, videoJob(id, id === VIDEO_OTHER_ID ? 'completed' : 'failed', { title: id, sourceUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/history?kind=video&jobId=${VIDEO_ID}`);
    const retry = page.getByRole('button', { name: '다시 요청', exact: true }).first();
    await waitForEnabled(retry);
    await retry.click();
    await page.getByRole('heading', { name: VIDEO_OTHER_ID, exact: true }).waitFor();
    assert.equal(await page.locator('.history-item').count(), 20);
    assert.equal(await page.getByRole('heading', { name: VIDEO_ID, exact: true }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 저장 실패를 반복해도 보존 범위 밖 접수증은 삭제·메뉴 복귀 뒤 되살아나지 않는다. */
async function verifyHistorySessionRetention() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  let creates = 0;
  const ids = [];
  try {
    await seedReceipts(page, [['video', VIDEO_ID, '2026-08-11T00:00:00.000Z']]);
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        creates += 1;
        const id = `99999999-9999-4999-8999-${String(creates).padStart(12, '0')}`;
        ids.push(id);
        return fulfillJson(route, videoJob(id, 'failed', { sourceUrl: 'https://youtu.be/dQw4w9WgXcQ' }));
      }
      if (url.pathname.startsWith('/downloads/')) return fulfillJson(route, videoJob(url.pathname.split('/').at(-1), 'failed', {
        title: url.pathname.split('/').at(-1), sourceUrl: 'https://youtu.be/dQw4w9WgXcQ',
      }));
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/history`);
    await page.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function () { throw new DOMException('blocked', 'QuotaExceededError'); };
    });
    for (let count = 1; count <= 21; count += 1) {
      const retry = page.getByRole('button', { name: '다시 요청', exact: true }).first();
      await waitForEnabled(retry);
      await retry.click();
      await waitForCondition(async () => creates === count && (await page.getByRole('heading', { name: ids.at(-1), exact: true }).count()) === 1);
    }
    assert.equal(await page.locator('.history-item').count(), 20);
    assert.equal(await page.getByRole('heading', { name: ids[0], exact: true }).count(), 0);
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    const newest = page.locator('article').filter({ has: page.getByRole('heading', { name: ids.at(-1), exact: true }) });
    await newest.getByRole('button', { name: /상세/ }).click();
    await newest.getByRole('button', { name: /내역에서 삭제/ }).click();
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByLabel('YouTube URL').waitFor();
    await page.getByRole('link', { name: '요청 내역', exact: true }).click();
    await page.getByRole('heading', { name: ids[1], exact: true }).waitFor();
    assert.equal(await page.locator('.history-item').count(), 19);
    assert.equal(await page.getByRole('heading', { name: ids[0], exact: true }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 접수 실패·준비 실패·취소는 기본값을 바꾸지 않고 저장 실패는 성공을 보존한다. */
async function verifyHistoryRetryBoundaries() {
  for (const outcome of ['request-error', 'readiness-error', 'cancel', 'storage']) {
    /** 실제 브라우저에서 지연시킬 준비 확인 응답. */
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let healthCalls = 0;
    let creates = 0;
    const context = await createContext({ viewport: { width: 390, height: 844 } });
    const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
    try {
      await seedReceipts(page, [
        ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
        ['video', LONG_VIDEO_ID, '2026-08-11T00:01:00.000Z'],
      ]);
      await routeApi(page, async ({ request, route, url }) => {
        if (url.pathname === '/health') {
          healthCalls += 1;
          if (healthCalls === 2) {
            await gate;
            if (outcome === 'readiness-error') return fulfillJson(route, {}, 503);
          }
          return fulfillJson(route, healthResponse());
        }
        if (url.pathname === `/downloads/${VIDEO_ID}` || url.pathname === `/downloads/${LONG_VIDEO_ID}`) {
          return fulfillJson(route, videoJob(url.pathname.split('/').at(-1), 'failed', { type: 'video', quality: '720', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
        }
        if (url.pathname === '/downloads' && request.method() === 'POST') {
          creates += 1;
          if (outcome === 'request-error') return fulfillJson(route, { message: '접수 서버 오류' }, 500);
          return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'queued', { type: 'video', quality: '720' }));
        }
        if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'completed', { title: '보존한 새 요청' }));
        return fulfillJson(route, {}, 404);
      });
      await page.emulateMedia({ colorScheme: outcome === 'storage' ? 'dark' : 'light' });
      await page.goto(`${staticServer.origin}/history`);
      await page.evaluate(() => localStorage.setItem('mytube-extract-request-preferences', JSON.stringify({ download: { mode: 'audio', quality: '192' }, whisperModel: 'small_en' })));
      if (outcome === 'storage') await page.evaluate(() => {
        window.originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function () { throw new DOMException('blocked', 'QuotaExceededError'); };
      });
      const retries = page.getByRole('button', { name: '다시 요청', exact: true });
      await waitForEnabled(retries.first());
      // 렌더 사이 틈 없이 두 항목을 연달아 눌러도 한 건만 접수한다.
      await retries.evaluateAll((buttons) => { buttons[0].click(); buttons[0].click(); buttons[1].click(); });
      await page.getByRole('button', { name: '요청 취소', exact: true }).waitFor();
      /** 새 재요청·취소 조작도 최소 44px의 실제 클릭 영역을 가진다. */
      const actionSizes = await page.locator('.history-actions button, button').filter({ hasText: /접수 중|요청 취소|다시 요청/ }).evaluateAll((buttons) => buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
      assert.ok(actionSizes.every((size) => size.width >= 44 && size.height >= 44));
      if (process.env.WEB_SMOKE_SCREENSHOTS) await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/history-accepting-${outcome}.png`, fullPage: true });
      assert.equal(await retries.isDisabled(), true);
      assert.equal(await page.getByRole('link', { name: '영상 추출', exact: true }).getAttribute('aria-disabled'), 'true');
      await page.getByRole('link', { name: '영상 추출', exact: true }).click({ force: true });
      assert.equal(new URL(page.url()).pathname, '/history');
      assert.equal(creates, 0);
      if (outcome === 'cancel') {
        await page.getByRole('button', { name: '요청 취소', exact: true }).click();
        await page.getByText('접수를 중단했습니다. 기존 내역과 작성 중인 입력은 그대로입니다.', { exact: true }).waitFor();
      }
      release();
      if (outcome === 'storage') {
        await page.getByRole('heading', { name: '보존한 새 요청', exact: true }).waitFor();
        assert.equal(creates, 1);
        await page.getByText(/내역을 저장하지 못했습니다/).waitFor();
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        assert.equal(await page.locator('input[name="quality"][value="720"]').isChecked(), true);
        await page.getByRole('link', { name: '요청 내역', exact: true }).click();
        await page.getByRole('heading', { name: '보존한 새 요청', exact: true }).waitFor();
        assert.equal(await page.locator('.history-item').count(), 3);
        // 저장소가 회복되면 다른 항목의 삭제와 되돌리기도 정상 복구돼야 한다.
        await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
        const oldRow = page.locator('article').filter({ has: page.locator(`#history-item-video-${VIDEO_ID}`) });
        await oldRow.getByRole('button', { name: /상세/ }).click();
        await oldRow.getByRole('button', { name: /내역에서 삭제/ }).click();
        await page.getByRole('button', { name: /되돌리기/ }).click();
        await waitForCondition(async () => (await page.locator('.history-item').count()) === 3);
        assert.equal(await page.getByText(/복원하지 못했습니다/).count(), 0);
      } else {
        if (outcome === 'request-error') await page.getByRole('alert').filter({ hasText: '요청을 접수하지 못했습니다.' }).waitFor();
        if (outcome === 'readiness-error') {
          await page.getByRole('button', { name: '서비스 상태 다시 확인', exact: true }).waitFor();
          await page.getByRole('button', { name: '서비스 상태 다시 확인', exact: true }).click();
        }
        await waitForEnabled(page.getByRole('button', { name: '다시 요청', exact: true }).first());
        assert.equal(creates, outcome === 'request-error' ? 1 : 0);
        assert.equal(await page.locator('.history-item').count(), 2);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).download), { mode: 'audio', quality: '192' });
        if (outcome === 'cancel') await waitForCondition(async () => page.getByRole('heading', { level: 3 }).evaluateAll((headings) => headings.some((heading) => document.activeElement === heading)));
      }
      assertNoRuntimeErrors();
    } finally {
      release();
      await context.close();
    }
  }
}

/** 파일 재선택은 이전 처리 방식으로 전송하고 두 종류의 초안은 보존한다. */
async function verifyHistorySubtitleRetry() {
  for (const status of ['failed', 'expired']) {
    for (const model of ['base_en', 'small_en']) {
      /** 상태·처리 방식마다 독립된 저장소와 브라우저. */
      const context = await createContext({ viewport: { width: 390, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context);
      const uploads = [];
      const bodies = [];
      let completes = 0;
      try {
        await seedReceipts(page, [['subtitle', SUBTITLE_ID, '2026-08-11T00:00:00.000Z']]);
        await page.route('https://upload.example/**', async (route) => {
          bodies.push(route.request().postDataBuffer().toString());
          return route.fulfill({ status: 200, body: '', headers: {
            'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"part"',
          } });
        });
        await routeApi(page, async ({ request, route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) return fulfillJson(route, { ...subtitleJob(SUBTITLE_ID, status), whisperModel: model });
          if (url.pathname === '/subtitles/uploads') {
            uploads.push(request.postDataJSON());
            return fulfillJson(route, { expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/retry.mp4', partSizeBytes: 1024,
              parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/retry' }], uploadId: 'retry-upload', uploadToken: 'retry-token' });
          }
          if (url.pathname === '/subtitles/uploads/complete') {
            completes += 1;
            return fulfillJson(route, { ...subtitleJob(SUBTITLE_OTHER_ID, 'queued'), whisperModel: model });
          }
          if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) return fulfillJson(route, { ...subtitleJob(SUBTITLE_OTHER_ID, 'completed'), fileName: '재선택 완료.mp4', whisperModel: model });
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/video`);
        await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
        await page.locator('input[name="quality"][value="192"]').check();
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.locator('input[type="file"]').setInputFiles({ name: '초안.mp4', mimeType: 'video/mp4', buffer: Buffer.from('draft bytes') });
        await page.getByRole('radio', { name: model === 'base_en' ? /정확도 우선/ : /속도 우선/ }).check();
        await page.getByRole('link', { name: '요청 내역', exact: true }).click();
        /** 키보드로 연 네이티브 선택기에 새 파일을 직접 전달한다. */
        const retry = page.getByRole('button', { name: '다시 요청', exact: true });
        await waitForEnabled(retry);
        await retry.focus();
        const chooserPromise = page.waitForEvent('filechooser');
        await page.keyboard.press('Enter');
        const chooser = await chooserPromise;
        await chooser.setFiles({ name: '재선택.mp4', mimeType: 'video/mp4', buffer: Buffer.from('reselected bytes') });
        await page.getByRole('heading', { name: '재선택 완료.mp4', exact: true }).waitFor();
        assert.equal(completes, 1);
        assert.equal(uploads.length, 1);
        assert.equal(uploads[0].fileName, '재선택.mp4');
        assert.equal(uploads[0].whisperModel, model);
        assert.deepEqual(bodies, ['reselected bytes']);
        assert.equal(new URL(page.url()).pathname, '/history');
        assert.equal(await page.locator('.history-item').count(), 2);
        assert.equal(await page.getByRole('link', { name: '다운로드', exact: true }).count(), 1);
        await waitForCondition(async () => page.getByRole('heading', { name: '재선택 완료.mp4', exact: true }).evaluate((element) => document.activeElement === element));
        assert.ok(await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)));
        assert.ok(await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_OTHER_ID)));
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
        assert.equal(await page.locator('input[name="quality"][value="192"]').isChecked(), true);
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.getByText('초안.mp4', { exact: true }).waitFor();
        assert.equal(await page.getByRole('radio', { name: model === 'base_en' ? /정확도 우선/ : /속도 우선/ }).isChecked(), true);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences'))), { download: { mode: 'audio', quality: '192' }, whisperModel: model });
        await page.reload();
        assert.equal(await page.getByRole('radio', { name: model === 'base_en' ? /속도 우선/ : /정확도 우선/ }).isChecked(), true);
        assert.equal(await page.getByText('초안.mp4', { exact: true }).count(), 0);
        assertNoRuntimeErrors();
      } finally { await context.close(); }
    }
  }
}

/** 파일 오류·취소·실패·늦은 성공과 다른 종류의 중복 실행을 같은 화면에서 확인한다. */
async function verifyHistorySubtitleBoundaries() {
  for (const outcome of ['selection', 'missing-model', 'readiness-error', 'too-large', 'upload-error', 'cancel-upload', 'late-success', 'storage']) {
    /** 취소 또는 저장 차단 이전에 멈출 네트워크 경계. */
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const context = await createContext({ viewport: { width: outcome === 'upload-error' ? 320 : outcome === 'late-success' ? 1280 : 390, height: 844 } });
    const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
    let uploads = 0;
    let completes = 0;
    let aborts = 0;
    let videos = 0;
    let recovered = false;
    let readinessFailed = false;
    try {
      await page.emulateMedia({ colorScheme: outcome === 'storage' ? 'dark' : 'light' });
      await seedReceipts(page, [['subtitle', SUBTITLE_ID, '2026-08-11T00:00:00.000Z'], ['video', VIDEO_ID, '2026-08-11T00:01:00.000Z']]);
      await page.route('https://upload.example/**', async (route) => {
        if (outcome === 'cancel-upload' || outcome === 'upload-error') await gate;
        return route.fulfill({ status: outcome === 'upload-error' ? 500 : 200, body: '', headers: {
          'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"part"',
        } });
      });
      await routeApi(page, async ({ request, route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, readinessFailed ? {} : healthResponse(), readinessFailed ? 503 : 200);
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) return fulfillJson(route, { ...subtitleJob(SUBTITLE_ID, 'failed'), whisperModel: outcome === 'missing-model' && !recovered ? null : 'small_en' });
        if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'failed', { sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
        if (url.pathname === '/downloads' && request.method() === 'POST') { videos += 1; return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'queued')); }
        if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'completed'));
        if (url.pathname === '/subtitles/uploads') {
          uploads += 1;
          if (outcome === 'too-large') return fulfillJson(route, {}, 413);
          return fulfillJson(route, { expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/retry.mp4', partSizeBytes: 1024,
            parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/retry' }], uploadId: 'retry-upload', uploadToken: 'retry-token' });
        }
        if (url.pathname === '/subtitles/uploads/complete') { completes += 1; await gate; return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'queued')); }
        if (url.pathname === '/subtitles/uploads/abort') { aborts += 1; return fulfillJson(route, {}); }
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) return fulfillJson(route, { ...subtitleJob(SUBTITLE_OTHER_ID, 'completed'), fileName: '새 자막.mp4' });
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/video`);
      await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
      await page.locator('input[name="quality"][value="192"]').check();
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.locator('input[type="file"]').setInputFiles({ name: '보존 초안.mp4', mimeType: 'video/mp4', buffer: Buffer.from('draft') });
      await page.getByRole('link', { name: '요청 내역', exact: true }).click();
      await page.evaluate(() => localStorage.setItem('mytube-extract-request-preferences', JSON.stringify({ download: { mode: 'audio', quality: '192' }, whisperModel: 'base_en' })));
      const row = page.locator('article').filter({ has: page.locator(`#history-item-subtitle-${SUBTITLE_ID}`) });
      const retry = row.getByRole('button', { name: '다시 요청', exact: true });
      if (outcome === 'missing-model') {
        await row.getByText('다시 요청할 조건을 확인할 수 없습니다. 상태를 다시 확인해 주세요.', { exact: true }).waitFor();
        assert.equal(await retry.isDisabled(), true);
        recovered = true;
        await row.getByRole('button', { name: '다시 확인', exact: true }).click();
        await waitForEnabled(retry);
        assert.equal(uploads, 0);
        assert.equal(await row.getByRole('heading').evaluate((element) => document.activeElement === element), true);
        continue;
      }
      await waitForEnabled(retry);
      const chooserPromise = page.waitForEvent('filechooser');
      await retry.click();
      const chooser = await chooserPromise;
      if (outcome === 'selection') {
        await page.locator('input[type="file"]').dispatchEvent('cancel');
        await row.getByText(/파일 선택을 취소했습니다/).waitFor();
        await waitForCondition(async () => row.getByRole('heading').evaluate((element) => document.activeElement === element));
        const invalidChooserPromise = page.waitForEvent('filechooser');
        await retry.click();
        const invalidChooser = await invalidChooserPromise;
        await invalidChooser.setFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('bad') });
        await row.getByText('mp4, mov, webm 영상 파일만 사용할 수 있습니다.', { exact: true }).waitFor();
        assert.equal(uploads, 0);
        assert.equal(completes, 0);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).whisperModel), 'base_en');
        continue;
      }
      if (outcome === 'readiness-error') readinessFailed = true;
      await chooser.setFiles({ name: 'retry.mp4', mimeType: 'video/mp4', buffer: Buffer.from('new file') });
      if (outcome === 'readiness-error') {
        await row.getByRole('button', { name: '서비스 상태 다시 확인', exact: true }).waitFor();
        readinessFailed = false;
        await row.getByRole('button', { name: '서비스 상태 다시 확인', exact: true }).click();
        await waitForEnabled(retry);
        assert.equal(uploads, 0);
        assert.equal(await row.getByRole('heading').evaluate((element) => document.activeElement === element), true);
        continue;
      }
      if (outcome === 'too-large') {
        await row.getByRole('alert').filter({ hasText: '파일이 너무 큽니다' }).waitFor();
      } else {
        await row.getByRole('button', { name: '요청 취소', exact: true }).waitFor();
        if (['late-success', 'storage'].includes(outcome)) await waitForCondition(async () => completes === 1);
        else await page.getByRole('progressbar', { name: '원본 업로드 진행률' }).waitFor();
        // 렌더된 비활성 버튼과 같은 이벤트 루프의 반복 클릭 모두 새 요청을 만들지 않는다.
        await page.getByRole('button', { name: /접수 중|다시 요청/ }).evaluateAll((buttons) => buttons.forEach((button) => { button.click(); button.click(); }));
        assert.equal(videos, 0);
        assert.equal(await page.getByRole('link', { name: '영상 추출', exact: true }).getAttribute('aria-disabled'), 'true');
        if (process.env.WEB_SMOKE_SCREENSHOTS) await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/subtitle-history-${outcome}.png`, fullPage: true });
        if (outcome === 'cancel-upload' || outcome === 'late-success') {
          await row.getByRole('button', { name: '요청 취소', exact: true }).click();
          await row.getByText(/접수를 중단했습니다/).waitFor();
          if (outcome === 'late-success') {
            await page.locator('article').filter({ has: page.locator(`#history-item-video-${VIDEO_ID}`) }).getByRole('button', { name: '다시 요청', exact: true }).click();
            await waitForCondition(async () => videos === 1);
          }
        }
        if (outcome === 'storage') await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('blocked', 'QuotaExceededError'); }; });
        release();
        if (outcome === 'upload-error') await row.getByRole('alert').filter({ hasText: '요청을 접수하지 못했습니다' }).waitFor();
        if (outcome === 'upload-error' || outcome === 'cancel-upload') { await waitForCondition(async () => aborts === 1); assert.equal(completes, 0); }
        if (outcome === 'late-success' || outcome === 'storage') {
          await page.getByRole('heading', { name: '새 자막.mp4', exact: true }).waitFor();
          assert.equal(completes, 1);
          await page.getByRole('link', { name: '자막 추출', exact: true }).click();
          await page.getByText('보존 초안.mp4', { exact: true }).waitFor();
          assert.equal(await page.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
          await page.getByRole('link', { name: '요청 내역', exact: true }).click();
          await page.getByRole('heading', { name: '새 자막.mp4', exact: true }).waitFor();
        }
      }
      assert.equal(uploads, 1);
      if (!['late-success', 'storage'].includes(outcome)) {
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).whisperModel), 'base_en');
        assert.equal(await page.locator('.history-item').count(), 2);
      }
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
      assert.equal(await page.locator('input[name="quality"][value="192"]').isChecked(), true);
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.getByText('보존 초안.mp4', { exact: true }).waitFor();
      assert.equal(await page.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
      assertNoRuntimeErrors();
    } finally { release(); await context.close(); }
  }
}

/** 실패·만료의 두 형식은 한 번의 실행으로 새 접수증을 만들고 독립 초안을 보존한다. */
async function verifyHistoryVideoRetry() {
  for (const type of ['video', 'audio']) {
    for (const status of ['failed', 'expired']) {
      /** 재요청마다 격리한 브라우저와 생성 요청 기록. */
      const context = await createContext({ viewport: { width: 390, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context);
      const requests = [];
      const quality = type === 'video' ? '720' : '128';
      const sourceUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      try {
        await seedReceipts(page, [['video', VIDEO_ID, '2026-08-11T00:00:00.000Z']]);
        await routeApi(page, async ({ request, route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, status, { type, quality, sourceUrl }));
          if (url.pathname === '/downloads' && request.method() === 'POST') {
            requests.push(request.postDataJSON());
            return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'queued', { type, quality, sourceUrl }));
          }
          if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'completed', { title: '새 재요청', type, quality, sourceUrl }));
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/video`);
        await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
        await page.locator('input[name="quality"][value="192"]').check();
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.locator('input[type="file"]').setInputFiles({ name: 'draft.mp4', mimeType: 'video/mp4', buffer: Buffer.from('preserved bytes') });
        await page.getByRole('radio', { name: /정확도 우선/ }).check();
        await page.getByRole('link', { name: '요청 내역', exact: true }).click();
        /** 현재 구현이 입력 화면 링크로 남아 있으면 여기서 실패한다. */
        const retry = page.getByRole('button', { name: '다시 요청', exact: true });
        await retry.waitFor({ timeout: 3000 });
        await waitForEnabled(retry);
        await retry.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('heading', { name: '새 재요청', exact: true }).waitFor();
        await waitForCondition(async () => page.getByRole('heading', { name: '새 재요청', exact: true }).evaluate((heading) => document.activeElement === heading));
        assert.equal(new URL(page.url()).pathname, '/history');
        assert.deepEqual(requests, [{ url: sourceUrl, type, quality }]);
        assert.equal(await page.locator('.history-item').count(), 2);
        assert.ok(await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)));
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
        assert.equal(await page.locator('input[name="quality"][value="192"]').isChecked(), true);
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.getByText('draft.mp4', { exact: true }).waitFor();
        assert.equal(await page.getByText('draft.mp4', { exact: true }).count(), 1);
        assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences'))), { download: { mode: type, quality }, whisperModel: 'small_en' });
        await page.reload();
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        assert.equal(await page.getByLabel('YouTube URL').inputValue(), '');
        assert.equal(await page.locator(`input[name="quality"][value="${quality}"]`).isChecked(), true);
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 주요 행동은 접힌 상태에서, 삭제와 부가 정보는 키보드로 펼쳐 사용한다. */
async function verifyHistoryMinimalList() {
  /** 실제 목록을 확인할 독립 브라우저. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** 목록 페이지와 런타임 오류 수집기. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:03:00.000Z'],
      ['subtitle', SUBTITLE_ID, '2026-08-11T00:02:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed', { title: '완료된 영상' }));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(route, { ...subtitleJob(SUBTITLE_ID, 'failed'), whisperModel: 'small_en' });
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/history`);
    await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '다시 요청', exact: true }).isVisible(), true);
    assert.equal(await page.getByRole('button', { name: /내역에서 삭제/ }).count(), 0);
    assert.equal(await page.getByRole('progressbar').count(), 0);
    assert.equal(await page.locator('.request-flow').count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'sample.mp4', exact: true }).isVisible(), true);
    assert.equal(await page.getByText(/자막 · 정확도 우선/).isVisible(), true);
    assert.equal(await page.getByText('완료 파일은 3일 동안 보관됩니다.', { exact: true }).isVisible(), true);
    /** 제목에 연결된 상세 조작. */
    const details = page.getByRole('button', { name: '완료된 영상 상세', exact: true });
    assert.equal(await details.getAttribute('aria-expanded'), 'false');
    await details.focus();
    await page.keyboard.press('Enter');
    assert.equal(await details.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.getByRole('button', { name: '영상 요청 내역에서 삭제' }).isVisible(), true);
    assert.equal(await page.getByText('내역에서만 삭제하며 서버 작업은 취소하지 않습니다.', { exact: true }).first().isVisible(), true);
    await page.keyboard.press('Space');
    assert.equal(await details.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByRole('button', { name: /내역에서 삭제/ }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 다운로드 주소 누락은 조회 복구로 처리하고 종료된 요청의 진행률은 숨긴다. */
async function verifyHistoryMissingDownload() {
  /** 영상·자막 모두 기존 재조회 동작을 거친다. */
  for (const kind of ['video', 'subtitle']) {
    /** 주소 누락과 재조회 성공을 분리할 응답 상태. */
    let recovered = false;
    /** 처리 중 행과 함께 조회하는 독립 브라우저. */
    const context = await createContext();
    /** 현재 종류의 내역 페이지. */
    const { page, assertNoRuntimeErrors } = await createPage(context);
    /** 복구할 작업 식별자. */
    const jobId = kind === 'video' ? VIDEO_ID : SUBTITLE_ID;
    try {
      await seedReceipts(page, [
        [kind, jobId, '2026-08-11T00:01:00.000Z'],
        ['video', VIDEO_OTHER_ID, '2026-08-11T00:00:00.000Z'],
      ]);
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
          return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'processing', { title: '진행률 없는 작업', progress: null }));
        }
        if (url.pathname === `/downloads/${VIDEO_ID}` || url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
          /** 재확인 전에는 다운로드 주소가 없는 완료 응답. */
          const job = kind === 'video' ? videoJob(jobId, 'completed') : subtitleJob(jobId, 'completed');
          return fulfillJson(route, { ...job, downloadUrl: recovered ? job.downloadUrl : null });
        }
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/history`);
      await page.getByText('파일 확인 필요', { exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: '다운로드', exact: true }).count(), 0);
      assert.equal(await page.getByRole('link', { name: '다시 요청', exact: true }).count(), 0);
      assert.equal(await page.getByRole('progressbar').count(), 0);
      assert.equal(await receiptCount(page), 2);
      recovered = true;
      await page.getByRole('button', { name: '다시 확인', exact: true }).click();
      await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
      assert.equal(await page.getByText('파일 확인 필요', { exact: true }).count(), 0);
      assert.equal(await page.getByRole('progressbar').count(), 0);
      // 다음 처리 항목에 주요 행동이 없으면 닫힌 상세의 펼치기로 포커스를 돌린다.
      await page.locator('.history-details-toggle').first().click();
      await page.getByRole('button', { name: /내역에서 삭제/ }).click();
      await waitForHistoryCount(page, 1);
      /** 처리 중인 남은 항목의 보이는 조작. */
      const details = page.getByRole('button', { name: '진행률 없는 작업 상세', exact: true });
      await waitForCondition(async () => details.evaluate((element) => element === document.activeElement));
      assert.equal(await details.getAttribute('aria-expanded'), 'false');
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }
}

/** 메뉴 복귀 후 실제 파일 바이트와 처리 방식으로 업로드하고 새 요청을 시작한다. */
async function verifySubtitleDraftNavigation() {
  /** 두 종류의 초안을 함께 작성할 모바일 탭. */
  const context = await createContext({ viewport: { width: 390, height: 844 } });
  /** 사용자 조작과 런타임 오류를 확인할 화면. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 실제 업로드 세션에 전달된 원본과 선택값. */
  const uploads = [];
  /** 실제 분할 업로드로 보낸 파일 내용. */
  const parts = [];
  try {
    await page.route('https://upload.example/**', async (route) => {
      parts.push(route.request().postDataBuffer()?.toString());
      return route.fulfill({ status: 200, body: '', headers: {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"draft-part"',
      } });
    });
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
        uploads.push(request.postDataJSON());
        return fulfillJson(route, {
          expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/draft.mp4', partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/draft' }],
          uploadId: 'draft-upload', uploadToken: 'draft-token',
        });
      }
      if (url.pathname === '/subtitles/uploads/complete' || url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'completed', { fileName: 'draft.mp4' }));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
    await page.locator('input[name="quality"][value="192"]').check();
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: 'draft.mp4', mimeType: 'video/mp4', buffer: Buffer.from('original subtitle draft bytes') });
    await page.getByRole('radio', { name: /정확도 우선/ }).check();
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
    assert.equal(await page.locator('input[name="quality"][value="192"]').isChecked(), true);
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.locator('.subtitle-form').waitFor();
    assert.equal(await page.getByText('draft.mp4', { exact: true }).count(), 1);
    assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
    await waitForEnabled(page.getByRole('button', { name: '영어 SRT 생성' }));
    await page.getByRole('button', { name: '영어 SRT 생성' }).click();
    await page.getByRole('heading', { name: '영어 자막 파일이 준비되었습니다' }).waitFor();
    assert.equal(uploads[0].fileName, 'draft.mp4');
    assert.equal(uploads[0].whisperModel, 'small_en');
    assert.deepEqual(parts, ['original subtitle draft bytes']);
    await page.evaluate(() => localStorage.setItem('mytube-extract-request-preferences', JSON.stringify({ download: { mode: 'audio', quality: '192' }, whisperModel: 'base_en' })));
    await page.getByRole('button', { name: '새 요청', exact: true }).click();
    await page.locator('.subtitle-form').waitFor();
    assert.equal(await page.locator('.selected-file-row').count(), 0);
    assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
    await waitForCondition(async () => page.getByRole('button', { name: '영상 선택 또는 드래그 (로컬 영상 파일)' }).evaluate((element) => document.activeElement === element));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).whisperModel), 'base_en');
    assert.ok(await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)));
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 새 탭·새로고침·기본값 변경은 작성 중 파일과 선택을 덮어쓰지 않는다. */
async function verifySubtitleDraftPreferences() {
  /** 실제 저장 공간을 공유하는 독립 탭 컨텍스트. */
  const context = await createContext();
  /** 메뉴 왕복과 새로고침을 확인할 화면. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  try {
    await routeApi(page, async ({ route, url }) => fulfillJson(route, url.pathname === '/health' ? healthResponse() : {}, url.pathname === '/health' ? 200 : 404));
    await page.goto(`${staticServer.origin}/subtitles`);
    assert.equal(await page.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
    await page.locator('input[type="file"]').setInputFiles({ name: 'first.mp4', mimeType: 'video/mp4', buffer: Buffer.from('first') });
    await page.getByRole('radio', { name: /정확도 우선/ }).check();
    await dispatchSubtitleFileDrop(page, page.locator('.subtitle-dropzone'), { name: 'invalid.txt', mimeType: 'text/plain' });
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    // 다른 요청이 기억한 기본값을 바꿔도 기존 초안 복원은 이를 덮어쓰지 않는다.
    await page.evaluate(() => localStorage.setItem('mytube-extract-request-preferences', JSON.stringify({ download: { mode: 'audio', quality: '128' }, whisperModel: 'base_en' })));
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.getByText('first.mp4', { exact: true }).waitFor();
    assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).whisperModel), 'base_en');
    /** 새 탭은 실제 원본 파일을 공유하지 않는다. */
    const otherPage = await context.newPage();
    await routeApi(otherPage, async ({ route }) => fulfillJson(route, healthResponse()));
    await otherPage.goto(`${staticServer.origin}/subtitles`);
    await otherPage.locator('.subtitle-form').waitFor();
    assert.equal(await otherPage.locator('.selected-file-row').count(), 0);
    assert.equal(await otherPage.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
    await otherPage.close();
    await page.reload();
    await page.locator('.subtitle-form').waitFor();
    assert.equal(await page.locator('.selected-file-row').count(), 0);
    assert.equal(await page.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
    await page.locator('input[type="file"]').setInputFiles({ name: 'replacement.mp4', mimeType: 'video/mp4', buffer: Buffer.from('replacement') });
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.getByText('replacement.mp4', { exact: true }).waitFor();
    await page.getByRole('button', { name: '지우기', exact: true }).click();
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.locator('.subtitle-form').waitFor();
    assert.equal(await page.locator('.selected-file-row').count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 접수 후 같은 화면의 복구용 파일은 메뉴 재진입에서 새 초안이 되지 않는다. */
async function verifySubtitleAcceptedDraftLifetime() {
  for (const status of ['queued', 'completed', 'failed', 'expired', 'status-error', 'storage-blocked']) {
    /** 각 접수 상태의 독립 저장 공간. */
    const context = await createContext({ viewport: { width: 390, height: 844 } });
    /** 상태 조회 실패와 저장 차단을 허용한 브라우저. */
    const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
    try {
      if (status === 'storage-blocked') {
        await page.addInitScript(() => {
          Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
          Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); };
        });
      }
      await routeSubtitleDraftUpload(page, async (route) => fulfillJson(route, subtitleJob(SUBTITLE_ID, 'queued')), status);
      await page.goto(`${staticServer.origin}/subtitles`);
      await page.locator('input[type="file"]').setInputFiles({ name: 'accepted.mp4', mimeType: 'video/mp4', buffer: Buffer.from('accepted') });
      await page.getByRole('radio', { name: /정확도 우선/ }).check();
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.getByText('accepted.mp4', { exact: true }).waitFor();
      await waitForEnabled(page.getByRole('button', { name: '영어 SRT 생성' }));
      await page.getByRole('button', { name: '영어 SRT 생성' }).click();
      if (['failed', 'expired', 'status-error'].includes(status)) {
        await page.getByRole('button', { name: '요청 설정으로 돌아가기' }).click();
        await page.getByText('accepted.mp4', { exact: true }).waitFor();
        assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
      } else {
        await page.getByRole('heading', { name: status === 'queued' ? '작업 대기 중입니다' : '영어 자막 파일이 준비되었습니다' }).waitFor();
      }
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.locator('.subtitle-form').waitFor();
      assert.equal(await page.locator('.selected-file-row').count(), 0, status);
      assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true, status);
      if (status === 'failed') {
        await page.locator('input[type="file"]').setInputFiles({ name: 'retry.mp4', mimeType: 'video/mp4', buffer: Buffer.from('retry') });
        await waitForEnabled(page.getByRole('button', { name: '영어 SRT 생성' }));
        await page.getByRole('button', { name: '영어 SRT 생성' }).click();
        await page.getByRole('button', { name: '요청 설정으로 돌아가기' }).click();
        await page.locator('input[type="file"]').setInputFiles({ name: 'new.mp4', mimeType: 'video/mp4', buffer: Buffer.from('new') });
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.getByText('new.mp4', { exact: true }).waitFor();
      }
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }
}

/** complete 응답과 취소가 경쟁할 때 접수된 파일과 새로 작성한 파일을 구분한다. */
async function verifySubtitleLateAcceptanceDraft() {
  for (const editAfterCancel of [false, true]) {
    /** 경쟁 상황별 독립 브라우저. */
    const context = await createContext();
    /** 지연 응답을 받는 자막 화면. */
    const { page, assertNoRuntimeErrors } = await createPage(context);
    /** 서버 접수 요청 시작 신호. */
    const started = Promise.withResolvers();
    /** 사용자 취소·편집 후 성공을 반환하는 게이트. */
    const gate = Promise.withResolvers();
    try {
      await routeSubtitleDraftUpload(page, async (route) => {
        started.resolve();
        await gate.promise;
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'queued'));
      });
      await page.goto(`${staticServer.origin}/subtitles`);
      await page.locator('input[type="file"]').setInputFiles({ name: 'late.mp4', mimeType: 'video/mp4', buffer: Buffer.from('late') });
      await page.getByRole('radio', { name: /정확도 우선/ }).check();
      await waitForEnabled(page.getByRole('button', { name: '영어 SRT 생성' }));
      await page.getByRole('button', { name: '영어 SRT 생성' }).click();
      await started.promise;
      await page.getByRole('button', { name: '요청 취소' }).click();
      await page.getByText('late.mp4', { exact: true }).waitFor();
      if (editAfterCancel) {
        await page.locator('input[type="file"]').setInputFiles({ name: 'after-cancel.mp4', mimeType: 'video/mp4', buffer: Buffer.from('after-cancel') });
      }
      // 화면을 떠나도 늦은 성공 접수증과 제출 버전 판정은 완료되어야 한다.
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      gate.resolve();
      await waitForCondition(async () => (await receiptCount(page)) === 1);
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.locator('.subtitle-form').waitFor();
      assert.equal(await page.locator('.selected-file-row').count(), editAfterCancel ? 1 : 0);
      if (editAfterCancel) await page.getByText('after-cancel.mp4', { exact: true }).waitFor();
      assert.equal(await page.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
      assertNoRuntimeErrors();
    } finally {
      gate.resolve();
      await context.close();
    }
  }
}

/** 자막 입력 수명 시나리오가 사용할 외부 분할 업로드·상태 응답. */
async function routeSubtitleDraftUpload(page, complete, status = 'queued') {
  await page.route('https://upload.example/**', (route) => route.fulfill({ status: 200, body: '', headers: {
    'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"draft-part"',
  } }));
  await routeApi(page, async ({ request, route, url }) => {
    if (url.pathname === '/health') return fulfillJson(route, healthResponse());
    if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') return fulfillJson(route, {
      expiresAt: '2026-10-05T12:00:00.000Z', objectKey: 'source/draft.mp4', partSizeBytes: 1024,
      parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/draft' }], uploadId: 'draft-upload', uploadToken: 'draft-token',
    });
    if (url.pathname === '/subtitles/uploads/complete') return complete(route);
    if (url.pathname === '/subtitles/uploads/abort') return fulfillJson(route, {});
    if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
      if (status === 'status-error') return fulfillJson(route, { message: 'forbidden' }, 403);
      return fulfillJson(route, subtitleJob(SUBTITLE_ID, status === 'storage-blocked' ? 'completed' : status));
    }
    return fulfillJson(route, {}, 404);
  });
}

/** 취소 뒤 늦게 성공한 접수는 내역에 남고 새로 편집한 초안은 보존된다. */
async function verifyVideoLateAcceptanceDraft() {
  for (const editAfterCancel of [false, true]) {
    /** 취소 경쟁별 독립 탭. */
    const context = await createContext();
    /** 실제 앱과 브라우저 오류 검사. */
    const { page, assertNoRuntimeErrors } = await createPage(context);
    /** 서버 접수 응답을 취소·편집 뒤에 반환할 제어 장치. */
    const gate = Promise.withResolvers();
    /** 실제 생성 요청이 시작된 시점. */
    const started = Promise.withResolvers();
    try {
      await page.addInitScript(() => {
        /** 생성 요청만 취소 신호보다 성공 응답이 우선하는 통신 경계를 재현한다. */
        const originalFetch = window.fetch;
        window.fetch = (input, init) => originalFetch(input,
          init?.method === 'POST' && String(input).endsWith('/downloads')
            ? { ...init, signal: undefined }
            : init,
        );
      });
      await routeApi(page, async ({ request, route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === '/downloads' && request.method() === 'POST') {
          started.resolve();
          await gate.promise;
          return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
        }
        if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/video`);
      await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
      await waitForEnabled(page.getByRole('button', { name: '추출 요청', exact: true }));
      await page.getByRole('button', { name: '추출 요청', exact: true }).click();
      await started.promise;
      await page.getByRole('button', { name: '요청 취소', exact: true }).click();
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      if (editAfterCancel) {
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        await page.getByLabel('YouTube URL').fill('https://youtu.be/another_DEF0');
      }
      gate.resolve();
      await waitForCondition(async () => await receiptCount(page) === 1);
      if (editAfterCancel) await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      assert.equal(await page.getByLabel('YouTube URL').inputValue(), editAfterCancel ? 'https://youtu.be/another_DEF0' : '');
      assertNoRuntimeErrors();
    } finally {
      gate.resolve();
      await context.close();
    }
  }
}

/** 미제출 영상 초안을 메뉴 복귀 뒤 실제 생성 요청까지 이어서 사용한다. */
async function verifyVideoDraftNavigation() {
  /** 메뉴 전환을 확인할 독립 브라우저 세션. */
  const context = await createContext();
  /** 실제 화면과 런타임 오류 검사. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 서버로 전달된 생성 조건. */
  const requests = [];
  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        requests.push(request.postDataJSON());
        return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    assert.equal(await page.locator('input[name="mode"][value="audio"]').isChecked(), true);
    assert.equal(await page.locator('input[name="quality"][value="320"]').isChecked(), true);
    await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
    await page.locator('input[name="mode"][value="video"]').check();
    assert.equal(await page.locator('input[name="quality"][value="1080"]').isChecked(), true);
    await page.locator('input[name="quality"][value="720"]').check();
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.getByRole('heading', { name: '자막 추출', exact: true }).waitFor();
    await page.getByRole('link', { name: '요청 내역', exact: true }).click();
    await page.locator('.usage-guide summary').click();
    await page.getByRole('link', { name: '설정', exact: true }).click();
    // 다른 요청이 이후 기본값을 바꿔도 작성 중 초안과 복원 시 저장 규칙은 독립적이다.
    await page.evaluate(() => localStorage.setItem('mytube-extract-request-preferences', JSON.stringify({
      download: { mode: 'audio', quality: '128' }, whisperModel: 'base_en',
    })));
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
    assert.equal(await page.locator('input[name="quality"][value="720"]').isChecked(), true);
    await waitForEnabled(page.getByRole('button', { name: '추출 요청', exact: true }));
    await page.getByRole('button', { name: '추출 요청', exact: true }).click();
    await page.getByRole('heading', { name: '파일이 준비되었습니다' }).waitFor();
    assert.deepEqual(requests, [{ url: 'https://youtu.be/abc123_DEF0', type: 'video', quality: '720' }]);
    await page.getByRole('button', { name: '새 요청', exact: true }).click();
    assert.equal(await page.getByLabel('YouTube URL').inputValue(), '');
    assert.equal(await page.locator('input[name="quality"][value="720"]').isChecked(), true);
    assert.equal(await receiptCount(page), 1);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('mytube-extract-request-preferences')).download), { mode: 'audio', quality: '128' });
    await page.getByLabel('YouTube URL').fill('https://youtu.be/another_DEF0');
    // 같은 브라우저의 새 탭도 원본 주소를 공유하지 않는다.
    const otherPage = await context.newPage();
    await routeApi(otherPage, ({ route }) => fulfillJson(route, healthResponse()));
    await otherPage.goto(`${staticServer.origin}/video`);
    assert.equal(await otherPage.getByLabel('YouTube URL').inputValue(), '');
    assert.equal(await otherPage.locator('input[name="quality"][value="128"]').isChecked(), true);
    await otherPage.close();
    await page.reload();
    assert.equal(await page.getByLabel('YouTube URL').inputValue(), '');
    assert.equal(await page.locator('input[name="quality"][value="128"]').isChecked(), true);
    await page.locator('input[name="mode"][value="video"]').check();
    await page.locator('input[name="mode"][value="audio"]').check();
    assert.equal(await page.locator('input[name="quality"][value="320"]').isChecked(), true);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 접수된 원본의 화면 복구 수명과 저장 불가 시 메모리 선택을 확인한다. */
async function verifyVideoAcceptedDraftLifetime() {
  for (const status of ['queued', 'completed', 'failed', 'expired', 'status-error', 'storage-blocked']) {
    /** 상태별로 독립된 탭과 저장 공간. */
    const context = await createContext({ viewport: { width: 390, height: 844 } });
    /** 상태 조회 실패만 허용하는 오류 수집기. */
    const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
    /** 생성 요청 조건 기록. */
    const requests = [];
    try {
      if (status === 'storage-blocked') {
        await page.addInitScript(() => {
          Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
          Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); };
        });
      }
      await routeApi(page, async ({ request, route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === '/downloads' && request.method() === 'POST') {
          requests.push(request.postDataJSON());
          return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
        }
        if (url.pathname === `/downloads/${VIDEO_ID}`) {
          if (status === 'status-error') return fulfillJson(route, { message: 'forbidden' }, 403);
          return fulfillJson(route, videoJob(VIDEO_ID, status === 'storage-blocked' ? 'completed' : status));
        }
        return fulfillJson(route, {}, 404);
      });
      await page.goto(`${staticServer.origin}/video`);
      await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
      await page.locator('input[name="mode"][value="video"]').check();
      await page.locator('input[name="quality"][value="360"]').check();
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
      await waitForEnabled(page.getByRole('button', { name: '추출 요청', exact: true }));
      await page.getByRole('button', { name: '추출 요청', exact: true }).click();
      if (['failed', 'expired', 'status-error'].includes(status)) {
        await page.getByRole('button', { name: '요청 설정으로 돌아가기' }).click();
        assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/abc123_DEF0');
        assert.equal(await page.locator('input[name="quality"][value="360"]').isChecked(), true);
      } else {
        await page.getByRole('heading', { name: status === 'queued' ? '작업 대기 중입니다' : '파일이 준비되었습니다' }).waitFor();
      }
      await page.getByRole('link', { name: '자막 추출', exact: true }).click();
      await page.getByRole('link', { name: '영상 추출', exact: true }).click();
      assert.equal(await page.getByLabel('YouTube URL').inputValue(), '', status);
      assert.equal(await page.locator('input[name="quality"][value="360"]').isChecked(), true, status);
      assert.deepEqual(requests, [{ url: 'https://youtu.be/abc123_DEF0', type: 'video', quality: '360' }]);
      if (status === 'failed') {
        await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
        await waitForEnabled(page.getByRole('button', { name: '추출 요청', exact: true }));
        await page.getByRole('button', { name: '추출 요청', exact: true }).click();
        await page.getByRole('button', { name: '요청 설정으로 돌아가기' }).click();
        await page.getByLabel('YouTube URL').fill('https://youtu.be/another_DEF0');
        await page.getByRole('link', { name: '자막 추출', exact: true }).click();
        await page.getByRole('link', { name: '영상 추출', exact: true }).click();
        assert.equal(await page.getByLabel('YouTube URL').inputValue(), 'https://youtu.be/another_DEF0');
      }
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }
}

async function verifyRequestRoutesDoNotRestore() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  const statusRequests = [];

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
      ['subtitle', SUBTITLE_ID, '2026-08-11T00:01:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname.includes(VIDEO_ID) || url.pathname.includes(SUBTITLE_ID)) {
        statusRequests.push(url.pathname);
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    await page.getByRole('heading', { name: '영상 추출' }).waitFor();
    await page.goto(`${staticServer.origin}/subtitles`);
    await page.getByRole('heading', { name: '자막 추출' }).waitFor();

    assert.deepEqual(statusRequests, []);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 자막 요청 오류 복구 뒤 파일 보존과 focus 이동을 검증한다. */
async function verifySubtitleRequestErrorRecovery() {
  /** 자막 요청 오류 복구의 파일 보존과 focus를 확인할 context. */
  const failureContext = await createContext({
    viewport: { height: 844, width: 390 },
  });
  /** 자막 요청 오류 복구를 확인할 page. */
  const { page: failurePage, assertNoRuntimeErrors: assertFailureNoErrors } =
    await createPage(failureContext, { ignoreHttpErrors: true });

  try {
    await routeApi(failurePage, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (
        url.pathname === '/subtitles/uploads' &&
        request.method() === 'POST'
      ) {
        return fulfillJson(route, {}, 500);
      }
      return fulfillJson(route, {}, 404);
    });
    await failurePage.goto(`${staticServer.origin}/subtitles`);
    await failurePage.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.from('failed-video'),
      mimeType: 'video/mp4',
      name: 'failed-video.mp4',
    });
    const failureSubmit = failurePage.getByRole('button', {
      name: '영어 SRT 생성',
    });
    await waitForEnabled(failureSubmit);
    await failureSubmit.click();
    await failurePage
      .getByText('영어 SRT 생성 요청에 실패했습니다. 다시 시도해 주세요.')
      .waitFor();
    await failurePage
      .getByRole('button', { name: '요청 설정으로 돌아가기' })
      .click();
    const recoveredPicker = failurePage.getByRole('button', {
      name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
    });
    await waitForCondition(async () =>
      recoveredPicker.evaluate((element) => document.activeElement === element),
    );
    await failurePage.getByText('failed-video.mp4', { exact: true }).waitFor();
    await failurePage.getByRole('radio', { name: /정확도 우선/ }).check();
    await failurePage.getByRole('link', { name: '영상 추출', exact: true }).click();
    await failurePage.getByRole('link', { name: '자막 추출', exact: true }).click();
    await failurePage.getByText('failed-video.mp4', { exact: true }).waitFor();
    assert.equal(await failurePage.getByRole('radio', { name: /정확도 우선/ }).isChecked(), true);
    assertFailureNoErrors();
  } finally {
    await failureContext.close();
  }
}

/** 영상·자막 요청 route의 worker health 네 상태와 재확인을 검증한다. */
/** 완료 주소가 없는 응답은 빈 다운로드 대신 기존 내역 조회로 복구한다. */
async function verifyVideoMissingDownload() {
  /** 완료 주소 복구용 독립 브라우저. */
  const context = await createContext();
  /** 실제 영상 화면. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 내역 재조회에서 반환할 정상 파일 주소 여부. */
  let hasDownload = false;
  /** 중복 작업을 생성하지 않는지 확인할 요청 수. */
  let createCalls = 0;
  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        createCalls += 1;
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed', { downloadUrl: null }));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed', hasDownload ? {} : { downloadUrl: null }));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill('https://youtu.be/abc123_DEF0');
    /** 실제 제출 버튼. */
    const submit = page.getByRole('button', { name: '추출 요청', exact: true });
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '다운로드 주소를 확인할 수 없습니다', exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: '다운로드', exact: true }).count(), 0);
    hasDownload = true;
    await page.getByRole('link', { name: '요청 내역에서 다시 확인', exact: true }).click();
    await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('jobId'), VIDEO_ID);
    assert.equal(createCalls, 1);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 접수된 작업의 실제 진행과 완료를 준비 오류보다 우선한다. */
async function verifyVideoActualProgress() {
  /** 진행 상태를 제어할 독립 context. */
  const context = await createContext({ viewport: { width: 390, height: 844 } });
  /** 준비 오류는 의도한 응답이다. */
  const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
  /** 서버가 반환할 작업 상태. */
  let status = 'queued';
  /** 서버가 확인한 진행률. */
  let progress = null;
  /** 정상 초기 확인·제출 확인 이후 실패하는 준비 응답 횟수. */
  let healthCalls = 0;
  /** 준비 확인 주기를 넘겨 실제 작업 조회가 계속되는지 확인한다. */
  let statusCalls = 0;
  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') {
        healthCalls += 1;
        return healthCalls > 2 ? fulfillJson(route, {}, 503) : fulfillJson(route, healthResponse());
      }
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        assert.deepEqual(request.postDataJSON(), { url: 'https://youtu.be/abc123_DEF0', type: 'audio', quality: '192' });
        return fulfillJson(route, videoJob(VIDEO_ID, 'queued', { progress: null }));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        statusCalls += 1;
        return fulfillJson(route, videoJob(VIDEO_ID, status, { progress }));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill('https://youtu.be/abc123_DEF0');
    await page.getByRole('radio', { name: '192 kbps', exact: true }).check();
    /** 제출 버튼. */
    const submit = page.getByRole('button', { name: '추출 요청', exact: true });
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '작업 대기 중입니다', exact: true }).waitFor();
    assert.equal(await page.getByRole('progressbar').count(), 0);
    status = 'processing';
    await page.getByRole('heading', { name: '파일을 추출 중입니다', exact: true }).waitFor();
    // 받은 양을 아직 모르는 처리 중에는 막대도 숫자도 만들지 않는다.
    assert.equal(await page.getByRole('progressbar').count(), 0);
    assert.equal(await page.getByText(/\d+%/).count(), 0);
    progress = 50;
    await page.getByText('50%', { exact: true }).waitFor();
    assert.equal(await page.getByRole('progressbar', { name: '진행률' }).getAttribute('value'), '50');
    await waitForCondition(async () => statusCalls >= 8, 25_000);
    assert.equal(healthCalls, 2);
    assert.equal(await page.getByRole('heading', { name: '파일을 추출 중입니다', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: '서비스 상태 다시 확인' }).count(), 0);
    // 다 받은 뒤의 변환·업로드 구간은 100% 대신 마무리 중으로 알린다.
    progress = 100;
    await page.getByText('마무리 중', { exact: true }).waitFor();
    assert.equal(await page.getByRole('progressbar', { name: '진행률' }).getAttribute('value'), '100');
    assert.equal(await page.getByText('100%', { exact: true }).count(), 0);
    status = 'completed';
    await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
    assert.equal(await page.getByRole('progressbar').count(), 0);
    assert.equal(await page.getByText('100%', { exact: true }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 처리 중에 다음 영상을 요청해도 앞선 작업이 내역에서 이어지는지 검증한다. */
async function verifyVideoNextRequestWhileProcessing() {
  /** 두 작업을 차례로 접수할 독립 context. */
  const context = await createContext({ viewport: { width: 390, height: 844 } });
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 접수된 생성 요청 조건. */
  const requests = [];
  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        requests.push(request.postDataJSON());
        return fulfillJson(route, videoJob(requests.length === 1 ? VIDEO_ID : VIDEO_OTHER_ID, 'processing'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'processing', { title: '첫 영상' }));
      if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'processing', { title: '다음 영상' }));
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    /** 두 요청이 함께 쓰는 주소 입력과 제출 버튼. */
    const sourceUrl = page.getByRole('textbox', { name: 'YouTube URL', exact: true });
    const submit = page.getByRole('button', { name: '추출 요청', exact: true });
    await sourceUrl.fill('https://youtu.be/abc123_DEF0');
    await page.getByRole('radio', { name: '192 kbps', exact: true }).check();
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '파일을 추출 중입니다', exact: true }).waitFor();
    await page.getByRole('button', { name: '새 요청', exact: true }).click();
    assert.equal(await sourceUrl.inputValue(), '');
    assert.equal(await page.getByRole('radio', { name: '192 kbps', exact: true }).isChecked(), true);
    await waitForCondition(() => sourceUrl.evaluate((element) => element === document.activeElement));
    await sourceUrl.fill('https://youtu.be/another_DEF');
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '파일을 추출 중입니다', exact: true }).waitFor();
    assert.deepEqual(requests.map((request) => request.url), ['https://youtu.be/abc123_DEF0', 'https://youtu.be/another_DEF']);
    await page.getByRole('link', { name: '요청 내역', exact: true }).click();
    await page.getByRole('heading', { name: '첫 영상', exact: true }).waitFor();
    await page.getByRole('heading', { name: '다음 영상', exact: true }).waitFor();
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 준비 상태와 무관한 입력 편집, 제출 직전 확인과 복구를 검증한다. */
async function verifyVideoMinimalReadiness() {
  /** 모바일에서 실제 폼을 사용하는 독립 context. */
  const context = await createContext({ viewport: { width: 390, height: 844 } });
  /** 장애 응답은 의도된 fixture다. */
  const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
  /** 최초 확인을 지연시킬 해제 함수. */
  let releaseHealth;
  /** 최초 확인 응답 대기. */
  const gate = new Promise((resolve) => { releaseHealth = resolve; });
  /** 준비 확인 횟수. */
  let healthCalls = 0;
  /** 접수한 조건. */
  const requests = [];
  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') {
        healthCalls += 1;
        if (healthCalls === 1) await gate;
        if (healthCalls === 2) return fulfillJson(route, {}, 503);
        if (healthCalls === 3) return fulfillJson(route, healthResponse(false));
        return fulfillJson(route, healthResponse());
      }
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        requests.push(request.postDataJSON());
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/video`);
    /** 고정된 접근성 이름으로만 입력을 찾는다. */
    const input = page.getByRole('textbox', { name: 'YouTube URL', exact: true });
    /** 준비 확인 중에도 보이는 제출 버튼. */
    const submit = page.getByRole('button', { name: '추출 요청', exact: true });
    await input.fill('https://youtu.be/abc123_DEF0');
    await page.getByRole('radio', { name: /비디오/ }).check();
    await page.getByRole('radio', { name: '720p', exact: true }).check();
    // 확인 중에는 제출 버튼이 이름 대신 진행 표시를 보여 주고 따로 줄을 차지하지 않는다.
    assert.equal(await page.getByRole('button', { name: '서비스 확인 중', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('.request-readiness-notice').count(), 0);
    assert.equal(requests.length, 0);
    releaseHealth();
    await waitForEnabled(submit);
    assert.equal(await page.getByText('준비됨', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: '서비스 상태 다시 확인' }).count(), 0);
    // 제출 직전 확인이 실패하면 입력을 유지하고 접수를 막는다.
    await submit.click();
    await page.getByText('확인 실패', { exact: true }).waitFor();
    assert.equal(await input.inputValue(), 'https://youtu.be/abc123_DEF0');
    await input.fill('https://youtu.be/dQw4w9WgXcQ');
    assert.equal(await submit.isDisabled(), true);
    assert.equal(requests.length, 0);
    await page.getByRole('button', { name: '서비스 상태 다시 확인' }).click();
    await page.getByText('작업 준비 안 됨', { exact: true }).waitFor();
    await page.getByRole('button', { name: '지우기', exact: true }).click();
    await waitForCondition(async () => input.evaluate((element) => document.activeElement === element));
    await input.fill('https://youtu.be/abc123_DEF0');
    await page.getByRole('button', { name: '서비스 상태 다시 확인' }).click();
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
    assert.equal(healthCalls, 5);
    assert.deepEqual(requests, [{ url: 'https://youtu.be/abc123_DEF0', type: 'video', quality: '720' }]);
    assert.equal(await page.getByRole('progressbar').count(), 0);
    assertNoRuntimeErrors();
  } finally {
    releaseHealth();
    await context.close();
  }
}

async function verifyRequestReadinessStatus() {
  for (const width of [320, 390, 820, 821, 1280]) {
    for (const theme of ['light', 'dark']) {
      /** 준비 장애와 입력 편집을 확인할 브라우저. */
      const context = await createContext({ viewport: { width, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
      /** 첫 준비 확인을 지연시키는 gate. */
      let releaseHealth;
      const gate = new Promise((resolve) => { releaseHealth = resolve; });
      /** 확인 순서와 원치 않는 전송을 기록한다. */
      let healthCalls = 0;
      let submitCalls = 0;
      try {
        await page.addInitScript((preference) => localStorage.setItem('mytube-extract-theme-preference', preference), theme);
        await routeApi(page, async ({ request, route, url }) => {
          if (url.pathname === '/health') {
            healthCalls += 1;
            if (healthCalls === 1) await gate;
            if (healthCalls === 2) return fulfillJson(route, {}, 503);
            if (healthCalls === 3) return fulfillJson(route, healthResponse(false));
            return fulfillJson(route, healthResponse());
          }
          if (request.method() === 'POST') submitCalls += 1;
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/subtitles`);
        /** 준비 확인 중에도 편집 가능한 실제 입력. */
        const input = page.locator('input[type="file"]');
        const submit = page.getByRole('button', { name: '영어 SRT 생성', exact: true });
        /** 확인 중에 이름 대신 진행 표시를 보여 주는 제출 버튼. */
        const checkingSubmit = page.getByRole('button', { name: '서비스 확인 중', exact: true });
        await checkingSubmit.waitFor();
        await input.setInputFiles({ buffer: Buffer.from('video'), mimeType: 'video/mp4', name: 'before-ready.mp4' });
        await page.getByRole('radio', { name: /정확도 우선/ }).check();
        /** 입력을 마친 뒤 확인 중 제출 버튼의 세로 위치. 준비된 뒤와 같아야 한다. */
        const checkingSubmitTop = (await checkingSubmit.boundingBox()).y;
        assert.equal(await checkingSubmit.isDisabled(), true);
        assert.equal(await page.locator('.request-readiness-notice').count(), 0);
        assert.equal(submitCalls, 0);
        releaseHealth();
        await waitForEnabled(submit);
        // 확인 중에서 준비됨으로 넘어갈 때 제출 버튼이 밀리지 않는다.
        assert.equal((await submit.boundingBox()).y, checkingSubmitTop);
        assert.equal(await page.getByText('준비됨', { exact: true }).count(), 0);
        assert.equal(await page.getByRole('button', { name: '서비스 상태 다시 확인' }).count(), 0);
        await submit.click();
        await page.getByText('확인 실패', { exact: true }).waitFor();
        assert.equal(submitCalls, 0);
        await input.setInputFiles({ buffer: Buffer.from('video'), mimeType: 'video/mp4', name: 'changed.mp4' });
        await page.getByRole('button', { name: '서비스 상태 다시 확인' }).click();
        await page.getByText('작업 준비 안 됨', { exact: true }).waitFor();
        assert.equal(await page.getByText('changed.mp4', { exact: true }).count(), 1);
        await page.getByRole('radio', { name: /속도 우선/ }).check();
        await page.getByRole('button', { name: '지우기', exact: true }).click();
        await waitForCondition(async () => page.getByRole('button', { name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/ }).evaluate((element) => element === document.activeElement));
        await input.setInputFiles({ buffer: Buffer.from('video'), mimeType: 'video/mp4', name: 'retry.mp4' });
        await page.getByRole('button', { name: '서비스 상태 다시 확인' }).click();
        await waitForEnabled(submit);
        assert.equal(await page.getByRole('radio', { name: /속도 우선/ }).isChecked(), true);
        assert.equal(await page.getByText('retry.mp4', { exact: true }).count(), 1);
        assert.equal(submitCalls, 0);
        assertNoRuntimeErrors();
      } finally {
        releaseHealth();
        await context.close();
      }
    }
  }
}

/** 준비 확인과 재확인이 진행되는 동안 요청 control이 제자리에 있는지 확인한다. */
async function verifyReadinessLayoutStability() {
  for (const width of [320, 1280]) {
    // 영상: 최초 확인 중 → 준비됨에서 제출 버튼이 움직이지 않는다.
    {
      const context = await createContext({ viewport: { width, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context);
      /** 최초 준비 확인을 붙잡는 gate. */
      let releaseHealth;
      const gate = new Promise((resolve) => { releaseHealth = resolve; });
      try {
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') {
            await gate;
            return fulfillJson(route, healthResponse());
          }
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/video`);
        /** 확인 중에 이름 대신 진행 표시를 보여 주는 제출 버튼. */
        const checkingSubmit = page.getByRole('button', { name: '서비스 확인 중', exact: true });
        await checkingSubmit.waitFor();
        await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill('https://youtu.be/abc123_DEF0');
        /** 확인 중 제출 버튼의 위치와 크기. */
        const checkingBox = await checkingSubmit.boundingBox();
        releaseHealth();
        /** 준비된 뒤 원래 이름으로 돌아온 제출 버튼. */
        const submit = page.getByRole('button', { name: '추출 요청', exact: true });
        await waitForEnabled(submit);
        assert.deepEqual(await submit.boundingBox(), checkingBox);
        assertNoRuntimeErrors();
      } finally {
        releaseHealth();
        await context.close();
      }
    }

    // 영상: 실패 뒤 재확인하는 동안 실패 안내가 그대로 남아 제출 버튼이 움직이지 않는다.
    {
      const context = await createContext({ viewport: { width, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context, { ignoreHttpErrors: true });
      /** 재확인 응답을 붙잡는 gate. */
      let releaseRetry;
      const gate = new Promise((resolve) => { releaseRetry = resolve; });
      /** 준비 확인 횟수. */
      let healthCalls = 0;
      try {
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') {
            healthCalls += 1;
            if (healthCalls === 1) return fulfillJson(route, {}, 503);
            await gate;
            return fulfillJson(route, healthResponse());
          }
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/video`);
        await page.getByText('확인 실패', { exact: true }).waitFor();
        await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill('https://youtu.be/abc123_DEF0');
        /** 준비 전후로 이름이 같은 제출 버튼. */
        const submit = page.getByRole('button', { name: '추출 요청', exact: true });
        /** 재확인 버튼. */
        const retry = page.getByRole('button', { name: '서비스 상태 다시 확인' });
        /** 실패 안내가 보이는 동안의 제출 버튼 위치. */
        const failedBox = await submit.boundingBox();
        /** 재확인 전 재확인 버튼 크기. */
        const retryBox = await retry.boundingBox();
        await retry.click();
        await waitForCondition(async () => retry.isDisabled());
        assert.equal(await retry.innerText(), '확인 중');
        assert.equal(await page.getByText('확인 실패', { exact: true }).count(), 1);
        assert.deepEqual(await submit.boundingBox(), failedBox);
        assert.deepEqual(await retry.boundingBox(), retryBox);
        releaseRetry();
        await waitForEnabled(submit);
        assert.equal(await page.locator('.request-readiness-notice').count(), 0);
        assertNoRuntimeErrors();
      } finally {
        releaseRetry();
        await context.close();
      }
    }

    // 요청 내역: 확인 중에는 재요청 버튼이 진행 표시를 보여 주고, 준비된 뒤에도 항목 위치와 높이가 같다.
    {
      const context = await createContext({ viewport: { width, height: 844 } });
      const { page, assertNoRuntimeErrors } = await createPage(context);
      /** 최초 준비 확인을 붙잡는 gate. */
      let releaseHealth;
      const gate = new Promise((resolve) => { releaseHealth = resolve; });
      try {
        await seedReceipts(page, [['video', VIDEO_ID, '2026-08-11T00:00:00.000Z']]);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') {
            await gate;
            return fulfillJson(route, healthResponse());
          }
          if (url.pathname === `/downloads/${VIDEO_ID}`) return fulfillJson(route, videoJob(VIDEO_ID, 'failed'));
          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/history`);
        /** 확인 중인 재요청 버튼. */
        const checkingRetry = page.getByRole('button', { name: '서비스 확인 중', exact: true });
        await checkingRetry.waitFor();
        assert.equal(await checkingRetry.isDisabled(), true);
        /** 재요청 버튼이 속한 내역 항목. */
        const item = page.locator('li', { has: checkingRetry });
        /** 확인 중 내역 항목의 위치와 크기. */
        const checkingItemBox = await item.boundingBox();
        releaseHealth();
        /** 준비된 뒤 원래 이름으로 돌아온 재요청 버튼. */
        const retry = page.getByRole('button', { name: '다시 요청', exact: true });
        await retry.waitFor();
        assert.deepEqual(await page.locator('li', { has: retry }).boundingBox(), checkingItemBox);
        assertNoRuntimeErrors();
      } finally {
        releaseHealth();
        await context.close();
      }
    }
  }
}

/** 헤더의 사용 안내 disclosure가 모든 주요 route에서 열리고 닫히는지 확인한다. */
async function verifyUsageGuideDisclosure() {
  /** 사용 안내를 확인할 responsive viewport. */
  for (const width of [320, 390, 1280]) {
    /** 사용 안내 viewport 높이. */
    const height = width <= 820 ? 844 : 900;
    /** route별 사용 안내를 격리할 browser context. */
    const context = await createContext({ viewport: { height, width } });
    /** 사용 안내 상호작용을 확인할 page. */
    const { page, assertNoRuntimeErrors } = await createPage(context);

    try {
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        return fulfillJson(route, {}, 404);
      });

      for (const routePath of RESPONSIVE_NAVIGATION_ROUTES) {
        await page.goto(staticServer.origin + routePath);
        /** 헤더에서 항상 접근할 수 있는 native details. */
        const guide = page.locator('.usage-guide');
        /** 사용 안내를 열고 닫는 native summary. */
        const summary = guide.locator('summary');
        await summary.waitFor();
        assert.equal(await guide.getAttribute('open'), null);
        const summaryBox = await summary.boundingBox();
        assert.ok(summaryBox && summaryBox.width >= 44 && summaryBox.height >= 44);
        assert.equal(await summary.getAttribute('aria-haspopup'), null);
        assert.equal(await summary.getAttribute('aria-expanded'), 'false');
        assert.equal(await guide.locator('.usage-guide__settings').count(), 1);
        assert.equal(await guide.getByText('API 응답을 기준으로 표시합니다.', { exact: true }).count(), 1);
        assert.equal(await guide.getByText('현재 브라우저에만 남습니다.', { exact: true }).count(), 1);
        assert.equal(await guide.getByText('기본 7일 보관됩니다.', { exact: true }).count(), 1);
        assert.equal(await guide.getByText('U', { exact: true }).count(), 0);
        assert.equal(await guide.getByText('F', { exact: true }).count(), 0);

        assert.equal(await summary.getAttribute('aria-label'), '더보기');
        assert.equal((await summary.textContent()).trim(), '…');
        assert.equal(await summary.evaluate((element) => getComputedStyle(element, '::after').content), 'none');
        await summary.focus();
        assert.equal(await summary.evaluate((element) => document.activeElement === element), true);
        assert.equal(await summary.evaluate((element) => element.matches(':focus-visible')), true);
        await page.keyboard.press('Enter');
        await guide.locator('.usage-guide__content').waitFor();
        assert.equal(await guide.getAttribute('open'), '');
        assert.equal(await summary.getAttribute('aria-expanded'), 'true');
        assert.equal(await guide.locator('.usage-guide__content').isVisible(), true);
        /** 더보기 disclosure에서 보조 설정으로 이동하는 link. */
        const settingsLink = guide.getByRole('link', { name: '설정' });
        assert.equal(await settingsLink.isVisible(), true);
        /** 설정 link의 실제 touch target. */
        const settingsBox = await settingsLink.boundingBox();
        assert.ok(settingsBox && settingsBox.width >= 44 && settingsBox.height >= 44);
        await page.keyboard.press('Escape');
        await waitForCondition(async () => (await guide.getAttribute('open')) === null);
        assert.equal(await summary.getAttribute('aria-expanded'), 'false');
        assert.equal(await summary.evaluate((element) => document.activeElement === element), true);

        if (width <= 560) {
          /** 높이가 다른 로고와 더보기 영역의 수직 중심을 비교한다. */
          const headerMetrics = await page.evaluate(() => {
            /** 헤더 브랜드의 실제 경계. */
            const brand = document.querySelector('.app-header .brand-lockup')?.getBoundingClientRect();
            /** 더보기 조작 영역을 포함한 유틸리티 경계. */
            const utilities = document.querySelector('.hero-utilities')?.getBoundingClientRect();
            return {
              brandCenter: brand ? brand.top + brand.height / 2 : undefined,
              utilitiesRight: utilities?.right,
              utilitiesCenter: utilities ? utilities.top + utilities.height / 2 : undefined,
            };
          });
          assert.ok(headerMetrics.brandCenter !== undefined);
          assert.ok(headerMetrics.utilitiesCenter !== undefined);
          assert.ok(Math.abs(headerMetrics.brandCenter - headerMetrics.utilitiesCenter) <= 1);
          assert.ok(headerMetrics.utilitiesRight !== undefined && headerMetrics.utilitiesRight <= width);
          /** 모바일 헤더는 브랜드와 보조 메뉴 한 줄만 차지한다. */
          assert.equal(
            await page.locator('.app-header').evaluate((element) =>
              Math.round(element.getBoundingClientRect().height),
            ),
            55,
          );
        }

        if (routePath === RESPONSIVE_NAVIGATION_ROUTES[0]) {
          await summary.press('Space');
          assert.equal(await guide.getAttribute('open'), '');
          await summary.press('Space');
          assert.equal(await guide.getAttribute('open'), null);
        }

        await summary.click();
        await guide.locator('.usage-guide__content').waitFor();
        await page.mouse.click(1, 1);
        await waitForCondition(async () =>
          (await guide.getAttribute('open')) === null &&
          (await summary.evaluate((element) => document.activeElement === element)),
        );
      }
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }
}

/** 데스크톱 주요 route의 body heading이 공통 top gap에 맞는지 확인한다. */
async function verifyDesktopRouteHeadingAlignment() {
  /** 데스크톱 route heading을 확인할 독립 context. */
  const context = await createContext({ viewport: { height: 900, width: 1280 } });
  /** route heading의 수직 리듬을 측정할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      return fulfillJson(route, {}, 404);
    });

    /** 각 route heading과 header의 실제 top gap. */
    const headingMetrics = [];
    for (const routePath of RESPONSIVE_NAVIGATION_ROUTES) {
      await page.goto(staticServer.origin + routePath);
      await page.locator('.phase-panel h2').waitFor();
      headingMetrics.push(
        await page.evaluate(() => {
          /** 공유 app header. */
          const header = document.querySelector('.app-header');
          /** 현재 route body heading. */
          const heading = document.querySelector('.phase-panel h2');
          /** root layout token. */
          const rootStyle = getComputedStyle(document.documentElement);
          return {
            headingTop: heading?.getBoundingClientRect().top,
            headerBottom: header?.getBoundingClientRect().bottom,
            routeTopGap: rootStyle.getPropertyValue('--layout-route-top-gap').trim(),
          };
        }),
      );
    }

    assert.equal(
      new Set(headingMetrics.map((metrics) => Math.round(metrics.headingTop))).size,
      1,
    );
    assert.ok(
      headingMetrics.every(
        (metrics) =>
          metrics.routeTopGap === '32px' &&
          metrics.headingTop !== undefined &&
          metrics.headerBottom !== undefined &&
          Math.abs(metrics.headingTop - metrics.headerBottom - 32) <= 1,
      ),
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifyVideoRequestFlows() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  let releaseCreate;
  let createStarted;
  const createStartedPromise = new Promise((resolve) => {
    createStarted = resolve;
  });
  const createGate = new Promise((resolve) => {
    releaseCreate = resolve;
  });

  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        createStarted();
        await createGate;
        return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}/file`) {
        return route.fulfill({
          body: 'downloaded-video',
          headers: {
            'Content-Disposition': 'attachment; filename="video.mp3"',
            'Content-Type': 'audio/mpeg',
          },
          status: 200,
        });
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    await page.getByLabel('YouTube URL').fill('https://www.youtube.com/watch?v=abc123_DEF0');
    const submit = page.getByRole('button', { name: '추출 요청' });
    await waitForEnabled(submit);
    await submit.click();
    await createStartedPromise;
    await page.getByRole('heading', { name: '추출 요청을 준비하고 있습니다' }).waitFor();
    assert.equal(await page.locator('.request-flow[data-flow-stage="extract"]').count(), 0);

    const historyLink = page.getByRole('link', { name: '요청 내역' });
    const videoLink = page.getByRole('link', { name: '영상 추출' });
    await page.locator('.usage-guide summary').click();
    const settingsLink = page.getByRole('link', { name: '설정' });
    assert.equal(await historyLink.getAttribute('aria-disabled'), 'true');
    assert.equal(await videoLink.getAttribute('aria-disabled'), null);
    assert.equal(await settingsLink.getAttribute('aria-disabled'), 'true');
    const navigationDescriptionId = await historyLink.getAttribute('aria-describedby');
    assert.ok(navigationDescriptionId);
    assert.match(
      await page.locator('[id="' + navigationDescriptionId + '"]').textContent(),
      /요청 접수 중에는 현재 작업을 마칠 때까지 다른 주요 메뉴로 이동할 수 없습니다/,
    );
    await historyLink.focus();
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).pathname, '/video');

    releaseCreate();
    assert.equal(new URL(page.url()).pathname, '/video');
    await page.getByRole('heading', { name: '파일이 준비되었습니다' }).waitFor();
    assert.equal(await page.locator('.request-flow[data-flow-stage="receipt"]').count(), 0);
    assert.equal(await page.getByRole('button', { name: '요청 취소' }).count(), 0);
    assert.equal(await page.locator('.worker-health-status').count(), 0);
    const storedReceipt = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? 'null'),
      receiptKey('video', VIDEO_ID),
    );
    assert.deepEqual(Object.keys(storedReceipt), ['acceptedAt']);
    assert.equal(typeof storedReceipt.acceptedAt, 'string');
    assert.equal(
      await page.getByRole('link', { name: '요청 내역' }).first().getAttribute('href'),
      '/history',
    );

    assert.equal(
      await page.getByRole('link', { name: '다운로드' }).getAttribute('href'),
      `${API_ORIGINS[0]}/downloads/${VIDEO_ID}/file`,
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }

  const failureContext = await createContext();
  const { page: failurePage, assertNoRuntimeErrors: assertFailureNoErrors } =
    await createPage(failureContext, { ignoreHttpErrors: true });

  try {
    await routeApi(failurePage, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        return fulfillJson(route, { message: 'failed' }, 500);
      }
      return fulfillJson(route, {}, 404);
    });
    await failurePage.goto(`${staticServer.origin}/video`);
    await failurePage.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
    const submit = failurePage.getByRole('button', { name: '추출 요청' });
    await waitForEnabled(submit);
    await submit.click();
    await failurePage.getByText('추출 요청에 실패했습니다. 다시 시도해 주세요.').waitFor();
    await failurePage
      .getByRole('button', { name: '요청 설정으로 돌아가기' })
      .click();
    const recoveredSourceUrl = failurePage.getByLabel('YouTube URL');
    await waitForCondition(async () =>
      recoveredSourceUrl.evaluate(
        (element) => document.activeElement === element,
      ),
    );
    assert.equal(
      await recoveredSourceUrl.inputValue(),
      'https://youtu.be/abc123_DEF0',
    );

    await failurePage.getByRole('link', { name: '자막 추출', exact: true }).click();
    await failurePage.getByRole('link', { name: '영상 추출', exact: true }).click();
    assert.equal(await recoveredSourceUrl.inputValue(), 'https://youtu.be/abc123_DEF0');
    assert.equal(new URL(failurePage.url()).pathname, '/video');
    assert.equal(await receiptCount(failurePage), 0);
    assertFailureNoErrors();
  } finally {
    await failureContext.close();
  }
}

/** 영상 job 생성 POST를 취소하고 입력·navigation·receipt 경계를 확인한다. */
async function verifyVideoRequestCancellation() {
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  const { page, assertNoRuntimeErrors } = await createPage(context);
  let releaseCreate;
  let createStarted;
  let cancelCalls = 0;
  const createStartedPromise = new Promise((resolve) => {
    createStarted = resolve;
  });
  const createGate = new Promise((resolve) => {
    releaseCreate = resolve;
  });

  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        createStarted();
        await createGate;
        try {
          await fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'queued'));
        } catch {
          // 취소된 browser fetch가 route 응답을 무시하는 것은 정상적인 경계다.
        }
        return;
      }
      if (url.pathname.includes('/cancel')) {
        cancelCalls += 1;
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    const sourceUrl = page.getByLabel('YouTube URL');
    await sourceUrl.fill('https://youtu.be/abc123_DEF0');
    const submit = page.getByRole('button', { name: '추출 요청' });
    await waitForEnabled(submit);
    await submit.click();
    await createStartedPromise;
    await page.getByRole('heading', { name: '추출 요청을 준비하고 있습니다' }).waitFor();

    await page.getByRole('button', { name: '요청 취소' }).click();
    await page.getByRole('heading', { name: '영상 추출' }).waitFor();
    await waitForCondition(async () =>
      sourceUrl.evaluate((element) => document.activeElement === element),
    );
    assert.equal(await sourceUrl.inputValue(), 'https://youtu.be/abc123_DEF0');
    await page
      .getByText('요청을 중단했습니다. 입력한 설정은 그대로입니다. 다시 요청할 수 있습니다.', {
        exact: true,
      })
      // 같은 문구를 담은 스크린리더 전용 공지 영역이 아니라 화면에 보이는 안내를 확인한다.
      .and(page.locator(':not(.visually-hidden)'))
      .waitFor();
    assert.equal(await receiptCount(page), 0);
    assert.equal(cancelCalls, 0);
    for (const link of await page.locator('nav[aria-label="주요 메뉴"]:visible a').all()) {
      assert.equal(await link.getAttribute('aria-disabled'), null);
    }
    assert.equal(await page.getByRole('button', { name: '요청 취소' }).count(), 0);

    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    assert.equal(await sourceUrl.inputValue(), 'https://youtu.be/abc123_DEF0');
    releaseCreate();
    await page.waitForTimeout(100);
    assert.equal(await receiptCount(page), 0);
    assertNoRuntimeErrors();
  } finally {
    releaseCreate?.();
    await context.close();
  }
}

/** 영상 요청의 작업 순서와 반응형 표면 계층을 viewport·theme별로 검증한다. */
async function verifyVideoTaskFirstLayout() {
  /** 작업 흐름을 확인할 responsive viewport 폭. */
  for (const width of [320, 390, 1280]) {
    /** 각 viewport에서 확인할 theme preference. */
    for (const theme of ['light', 'dark']) {
      /** 영상 요청 레이아웃을 확인할 독립 browser context. */
      const context = await createContext({
        viewport: { height: width <= 820 ? 844 : 900, width },
      });
      /** 영상 요청 레이아웃을 확인할 browser page. */
      const { page, assertNoRuntimeErrors } = await createPage(context);

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem('mytube-extract-theme-preference', preference);
        }, theme);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') {
            return fulfillJson(route, healthResponse());
          }

          return fulfillJson(route, {}, 404);
        });

        await page.goto(`${staticServer.origin}/video`);
        await page.getByRole('heading', { name: '영상 추출' }).waitFor();
        await page.getByLabel('YouTube URL').waitFor();
        await documentFontsReady(page);
        if (process.env.WEB_SMOKE_SCREENSHOTS) {
          await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/video-${width}-${theme}.png`, fullPage: true });
        }
        /** 영상 요청 제출 button. */
        const submit = page.getByRole('button', { name: '추출 요청' });
        // 클래스 존재가 아니라 배포 스타일의 실제 우선순위를 검증한다.
        assert.deepEqual(await submit.evaluate((element) => {
          /** 버튼에 최종 적용된 글꼴 스타일. */
          const style = getComputedStyle(element);
          return [style.fontSize, style.fontWeight, style.lineHeight];
        }), ['18px', '600', '18px']);
        assert.equal(await page.getByRole('list', { name: '추출 흐름' }).count(), 0);
        assert.deepEqual(
          await page.locator('.quality-grid .quality-chip').allTextContents(),
          ['128 kbps', '192 kbps', '320 kbps'],
        );
        await page.getByRole('radio', { name: /비디오/ }).check();
        assert.deepEqual(
          await page.locator('.quality-grid .quality-chip').allTextContents(),
          ['360p', '720p', '1080p'],
        );
        await page.getByRole('radio', { name: /오디오/ }).check();

        /** 현재 테마가 입력 control에 적용해야 하는 semantic 색상. */
        const expectedVideoInputTheme = theme === 'dark'
          ? {
              action: 'rgb(242, 240, 238)',
              border: 'rgb(133, 133, 133)',
              danger: 'rgb(255, 138, 128)',
              disabled: 'rgb(179, 176, 172)', // 비활성 주요 버튼 라벨은 읽을 수 있는 보조 텍스트색이다.
              focus: 'rgb(242, 240, 238)',
              onAction: 'rgb(24, 25, 27)',
              surface: 'rgb(32, 33, 36)',
              surfaceAlt: 'rgb(41, 42, 45)',
              textPrimary: 'rgb(242, 240, 238)',
            }
          : {
              action: 'rgb(72, 72, 72)',
              border: 'rgb(133, 133, 133)',
              danger: 'rgb(198, 40, 40)',
              disabled: 'rgb(104, 104, 104)', // 비활성 주요 버튼 라벨은 읽을 수 있는 보조 텍스트색이다.
              focus: 'rgb(72, 72, 72)',
              onAction: 'rgb(255, 255, 255)',
              surface: 'rgb(248, 248, 248)',
              surfaceAlt: 'rgb(239, 239, 239)',
              textPrimary: 'rgb(72, 72, 72)',
            };
        /** 영상 입력 control의 computed style을 읽는다. */
        const inputStyles = await page.evaluate(() => {
          /** URL 입력 frame. */
          const urlFrame = document.querySelector('.url-input-frame');
          /** 제출 button. */
          const submit = document.querySelector('button[type="submit"]');
          /** 형식 선택지. */
          const formatOptions = [...document.querySelectorAll('.segmented-control label')];
          /** 품질 선택지. */
          const qualityOptions = [...document.querySelectorAll('.quality-grid label')];
          /** 선택지 style을 직렬화한다. */
          const serializeOption = (element) => {
            const style = getComputedStyle(element);
            return {
              borderColor: style.borderTopColor,
              textColor: style.color,
              textDecoration: style.textDecorationLine,
            };
          };
          /** 제출 button style을 직렬화한다. */
          const submitStyle = getComputedStyle(submit);

          return {
            format: formatOptions.map(serializeOption),
            frame: {
              backgroundColor: getComputedStyle(urlFrame).backgroundColor,
              borderColor: getComputedStyle(urlFrame).borderTopColor,
              borderRadius: getComputedStyle(urlFrame).borderTopLeftRadius,
            },
            quality: qualityOptions.map(serializeOption),
            submit: {
              backgroundColor: submitStyle.backgroundColor,
              boxShadow: submitStyle.boxShadow,
              color: submitStyle.color,
            },
          };
        });
        assert.deepEqual(inputStyles.frame, {
          backgroundColor: expectedVideoInputTheme.surface,
          borderColor: expectedVideoInputTheme.border,
          borderRadius: '8px',
        });
        assert.equal(inputStyles.format[0].borderColor, expectedVideoInputTheme.action);
        assert.equal(inputStyles.format[0].textColor, expectedVideoInputTheme.textPrimary);
        assert.equal(inputStyles.format[0].textDecoration, 'underline');
        assert.equal(inputStyles.format[1].borderColor, expectedVideoInputTheme.border);
        assert.equal(inputStyles.format[1].textDecoration, 'none');
        assert.equal(inputStyles.quality.at(-1).borderColor, expectedVideoInputTheme.action);
        assert.equal(inputStyles.quality.at(-1).textDecoration, 'underline');
        assert.equal(inputStyles.submit.backgroundColor, expectedVideoInputTheme.surfaceAlt);
        assert.doesNotMatch(inputStyles.submit.boxShadow, /2px 8px/);
        assert.equal(inputStyles.submit.color, expectedVideoInputTheme.disabled);

        await page.getByLabel('YouTube URL').focus();
        const focusedFrameStyles = await page.locator('.url-input-frame').evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            borderColor: style.borderTopColor,
            outlineOffset: style.outlineOffset,
            outlineWidth: style.outlineWidth,
          };
        });
        assert.deepEqual(focusedFrameStyles, {
          borderColor: expectedVideoInputTheme.focus,
          outlineOffset: '2px',
          outlineWidth: '2px',
        });

        /** 작업 입력과 보조 readiness의 DOM 위치. */
        const documentOrder = await page.evaluate(() => {
          /** 영상 요청 form. */
          const form = document.querySelector('form');
          /** URL 입력을 포함한 작업 시작 field. */
          const urlField = form?.querySelector('input[type="url"]')?.closest('.field');
          /** 요청 form 안의 선택 fieldset 목록. */
          const fieldsets = [...(form?.querySelectorAll('fieldset') ?? [])];
          /** 추출 형식 선택 fieldset. */
          const formatFieldset = fieldsets.find(
            (fieldset) => fieldset.querySelector('legend')?.textContent === '추출 형식',
          );
          /** 품질 선택 fieldset. */
          const qualityFieldset = fieldsets.find(
            (fieldset) => fieldset.querySelector('legend')?.textContent === '품질',
          );
          /** 주요 요청 동작 button. */
          const submit = form?.querySelector('button[type="submit"]');
          /** form 뒤에 표시하는 readiness 안내. */
          const readiness = document.querySelector('.worker-health-status');

          return {
            formContainsReadiness: Boolean(form && readiness && form.contains(readiness)),
            indexes: [urlField, formatFieldset, qualityFieldset, submit].map(
              (element) => (element ? [...document.querySelectorAll('*')].indexOf(element) : -1),
            ),
          };
        });
        assert.equal(documentOrder.formContainsReadiness, false);
        assert.ok(documentOrder.indexes.every((index) => index >= 0));
        assert.ok(
          documentOrder.indexes.every(
            (index, position, indexes) => position === 0 || indexes[position - 1] < index,
          ),
        );

        /** 현재 영상 요청의 viewport·표면·하단 내비게이션 측정값. */
        const layoutMetrics = await page.evaluate(() => {
          /** 영상 요청 주 작업 영역. */
          const requestPanel = document.querySelector('section[aria-labelledby="request-title"]');
          /** 작업 시작 URL input. */
          const urlInput = document.querySelector('input[type="url"]');
          /** 주요 요청 동작 button. */
          const submit = document.querySelector('button[type="submit"]');
          /** form 뒤의 readiness 안내. */
          const readiness = document.querySelector('.worker-health-status');
            /** 현재 viewport에서 보이는 주요 navigation. */
            const visibleNavigation = [...document.querySelectorAll('nav[aria-label="주요 메뉴"]')]
              .find((element) => element.getClientRects().length > 0);
            /** 데스크톱 수직 리듬의 기준이 되는 헤더. */
            const header = document.querySelector('.app-header');
          /** 주 작업 영역의 computed surface 값. */
          const panelStyle = requestPanel ? getComputedStyle(requestPanel) : null;
          /** 요소의 viewport 영역을 직렬화한다. */
          const toBox = (element) => {
            /** 요소의 viewport 사각형. */
            const rect = element?.getBoundingClientRect();
            return rect
              ? { bottom: rect.bottom, height: rect.height, left: rect.left, right: rect.right, top: rect.top, width: rect.width }
              : null;
          };

          return {
            document: {
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
            },
            navigation: toBox(visibleNavigation),
            format: toBox(document.querySelector('.segmented-control')),
            quality: toBox(document.querySelector('.quality-grid')),
            header: toBox(header),
            panel: {
              backgroundColor: panelStyle?.backgroundColor,
              borderTopWidth: panelStyle?.borderTopWidth,
              boxShadow: panelStyle?.boxShadow,
              box: toBox(requestPanel),
            },
            readiness: toBox(readiness),
            submit: toBox(submit),
            url: toBox(urlInput),
          };
        });

        assert.deepEqual(layoutMetrics.document, {
          clientWidth: width,
          scrollWidth: width,
        });
        assert.equal(layoutMetrics.panel.borderTopWidth, '0px');
        assert.equal(layoutMetrics.panel.boxShadow, 'none');
        assert.equal(layoutMetrics.panel.backgroundColor, 'rgba(0, 0, 0, 0)');
        assert.ok(layoutMetrics.url);
        assert.equal(layoutMetrics.readiness, null);
        assert.ok(layoutMetrics.url.left >= 0);
        assert.ok(layoutMetrics.url.right <= width);
        assert.ok(layoutMetrics.submit);
        if (width === 1280) assert.ok(Math.abs(layoutMetrics.format.top - layoutMetrics.quality.top) <= 1);
        if (width <= 390) assert.ok(layoutMetrics.quality.top >= layoutMetrics.format.bottom);
        assert.equal(await page.locator('.submit-disabled-reason').count(), 0);
        assert.equal(
          await page.getByLabel('YouTube URL').getAttribute('aria-describedby'),
          'video-source-url-feedback',
        );

        if (width <= 820) {
          assert.ok(layoutMetrics.navigation);
          assert.ok(layoutMetrics.submit.bottom <= layoutMetrics.navigation.top);
        } else {
          assert.ok(layoutMetrics.header);
          assert.ok(layoutMetrics.panel.box);
          assert.ok(layoutMetrics.panel.box.top - layoutMetrics.header.bottom >= 24);
          assert.ok(layoutMetrics.panel.box.bottom <= 900 - 24);
        }

        assert.equal(await page.getByRole('button', { name: '지우기' }).count(), 0);
        await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).fill('not-a-url');
        await waitForCondition(async () =>
          (await page.getByLabel('YouTube URL').getAttribute('aria-invalid')) === 'true',
        );
        const invalidFrameColor = await page.locator('.url-input-frame').evaluate(
          (element) => getComputedStyle(element).borderTopColor,
        );
        assert.equal(invalidFrameColor, expectedVideoInputTheme.danger);
        await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
        /** 입력값이 있을 때 표시되는 URL 지우기 button. */
        const resetButton = page.getByRole('button', { name: '지우기' });
        await waitForEnabled(submit);
        const enabledSubmitStyles = await submit.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            backgroundColor: style.backgroundColor,
            boxShadow: style.boxShadow,
            color: style.color,
          };
        });
        assert.equal(enabledSubmitStyles.backgroundColor, expectedVideoInputTheme.action);
        assert.match(enabledSubmitStyles.boxShadow, /2px 8px/);
        assert.equal(enabledSubmitStyles.color, expectedVideoInputTheme.onAction);
        await page.locator('.usage-guide summary').click();
        /** 더보기 메뉴 안의 설정 navigation link. */
        const settingsLink = page.getByRole('link', { name: '설정' });
        /** URL 지우기 button의 viewport 영역. */
        const resetBox = await resetButton.boundingBox();
        /** 설정 link의 viewport 영역. */
        const settingsBox = await settingsLink.boundingBox();
        assert.ok(resetBox && resetBox.width >= 44 && resetBox.height >= 44);
        assert.ok(settingsBox && settingsBox.width >= 44 && settingsBox.height >= 44);
        await page.locator('.usage-guide summary').press('Escape');
        await waitForCondition(
          async () => (await page.locator('.usage-guide').getAttribute('open')) === null,
        );
        await resetButton.click();
        assert.equal(await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).inputValue(), '');
        await waitForCondition(async () => page.getByLabel('YouTube URL', { exact: true }).evaluate((element) => document.activeElement === element));
        assert.equal(await page.getByRole('button', { name: '지우기' }).count(), 0);
        // 긴 주소와 200% 글자 크기에서도 입력·선택·제출을 사용할 수 있어야 한다.
        await page.getByLabel('YouTube URL', { exact: true }).fill(`https://www.youtube.com/watch?v=abc123_DEF0&list=${'x'.repeat(300)}`);
        await page.evaluate(() => {
          /** 입력과 실제 텍스트를 가진 요소의 확대 전 글자 크기. */
          const sizes = [...document.querySelectorAll('body *')]
            .filter((element) => element.matches('input[type="url"]') || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
            .map((element) => [element, parseFloat(getComputedStyle(element).fontSize)]);
          for (const [element, size] of sizes) element.style.fontSize = `${size * 2}px`;
        });
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.getByRole('radio', { name: /비디오/ }).check();
        await page.getByRole('radio', { name: '720p', exact: true }).check();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        /** 확대된 제출과 하단 탭의 실제 좌표. */
        const enlarged = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          submitBottom: document.querySelector('button[type="submit"]').getBoundingClientRect().bottom,
          tabTop: document.querySelector('.bottom-tab-bar').getBoundingClientRect().top,
        }));
        assert.equal(enlarged.width, enlarged.scrollWidth);
        if (width <= 820) assert.ok(enlarged.submitBottom < enlarged.tabTop);
        assert.equal(await page.getByRole('textbox', { name: 'YouTube URL', exact: true }).count(), 1);
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 접수증 저장이 실패해도 현재 session의 요청 내역 deep link를 보존하는지 검증한다. */
async function verifyAcceptedJobStorageFallback() {
  /** 접수증 저장 실패를 재현할 독립 browser context. */
  const context = await createContext();
  /** 저장 실패 복구 흐름을 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await page.addInitScript((receiptPrefix) => {
      /** browser storage의 원래 setItem 구현. */
      const setItem = Storage.prototype.setItem;

      Storage.prototype.setItem = function blockReceiptWrite(key, value) {
        if (key.startsWith(receiptPrefix)) {
          throw new DOMException('Receipt storage is disabled.', 'SecurityError');
        }

        return setItem.call(this, key, value);
      };
    }, RECEIPT_PREFIX);
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'queued'));
      }
      if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'completed'));
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    await page.getByLabel('YouTube URL').fill('https://youtu.be/abc123_DEF0');
    /** 저장 실패 흐름에서 사용할 영상 추출 버튼. */
    const submit = page.getByRole('button', { name: '추출 요청' });
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '파일이 준비되었습니다' }).waitFor();

    /** 최근 접수 job을 보존해야 하는 요청 내역 링크. */
    const historyLink = page.getByRole('link', { name: '요청 내역' }).first();
    assert.equal(
      await historyLink.getAttribute('href'),
      `/history?kind=video&jobId=${VIDEO_OTHER_ID}`,
    );
    await historyLink.click();
    await page.getByRole('heading', { name: '요청 내역' }).waitFor();
    assert.equal(await page.locator('.history-item').count(), 1);
    assert.equal(new URL(page.url()).searchParams.get('jobId'), VIDEO_OTHER_ID);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifySubtitleRequestFlow(missingDownload = false) {
  /** 내역 재조회에서 정상 다운로드 주소로 복구할지 여부. */
  let hasDownload = !missingDownload;
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  const { page, assertNoRuntimeErrors } = await createPage(context);
  let releaseUpload;
  let uploadStarted;
  const uploadStartedPromise = new Promise((resolve) => {
    uploadStarted = resolve;
  });
  const uploadGate = new Promise((resolve) => {
    releaseUpload = resolve;
  });

  try {
    await page.route('https://upload.example/**', async (route) => {
      uploadStarted();
      await uploadGate;
      await route.fulfill({
        body: '',
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'ETag',
          ETag: '"part-1"',
        },
        status: 200,
      });
    });
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
        return fulfillJson(route, {
          expiresAt: '2026-08-13T12:00:00.000Z',
          objectKey: 'source/video.mp4',
          partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
          uploadId: 'upload-1',
          uploadToken: 'token-1',
        });
      }
      if (url.pathname === '/subtitles/uploads/complete') {
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'queued'));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'completed', hasDownload ? {} : { downloadUrl: null }));
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    await page.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.from('fake-video'),
      mimeType: 'video/mp4',
      name: 'sample.mp4',
    });
    const submit = page.getByRole('button', { name: '영어 SRT 생성' });
    await waitForEnabled(submit);
    await submit.click();
    await uploadStartedPromise;
    await page.getByRole('heading', { name: '원본 영상을 업로드 중입니다' }).waitFor();
    assert.equal(await page.locator('.request-flow[data-flow-stage="extract"]').count(), 0);

    const historyLink = page.getByRole('link', { name: '요청 내역' });
    const videoTab = page.getByRole('link', { name: '영상 추출' });
    const subtitleTab = page.getByRole('link', { name: '자막 추출' });
    await page.locator('.usage-guide summary').click();
    const settingsLink = page.getByRole('link', { name: '설정' });
    assert.equal(await historyLink.getAttribute('aria-disabled'), 'true');
    assert.equal(await videoTab.getAttribute('aria-disabled'), 'true');
    assert.equal(await subtitleTab.getAttribute('aria-disabled'), null);
    assert.equal(await settingsLink.getAttribute('aria-disabled'), 'true');
    await assertAccessibilityDisabled(context, page, '요청 내역');
    await historyLink.dispatchEvent('click');
    await videoTab.focus();
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).pathname, '/subtitles');

    releaseUpload();
    if (missingDownload) {
      await page.getByRole('heading', { name: '다운로드 주소를 확인할 수 없습니다', exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: '영어 SRT 다운로드', exact: true }).count(), 0);
      assert.equal(await page.getByRole('progressbar').count(), 0);
      hasDownload = true;
      await page.getByRole('link', { name: '요청 내역에서 다시 확인', exact: true }).click();
      await page.getByRole('link', { name: '다운로드', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('jobId'), SUBTITLE_ID);
      assert.equal(await receiptCount(page), 1);
      assertNoRuntimeErrors();
      return;
    }
    await page.getByRole('heading', { name: '영어 자막 파일이 준비되었습니다' }).waitFor();
    assert.equal(await page.locator('.request-flow[data-flow-stage="receipt"]').count(), 0);
    assert.equal(await page.getByRole('button', { name: '요청 취소' }).count(), 0);
    assert.equal(new URL(page.url()).pathname, '/subtitles');
    assert.equal(await page.locator('.worker-health-status').count(), 0);
    assert.equal(await receiptCount(page), 1);
    assert.equal(await page.getByRole('progressbar').count(), 0);
    assert.equal(await page.getByText('원본 파일', { exact: true }).count(), 1);
    assert.equal(await page.getByText('sample.mp4', { exact: true }).count(), 1);
    assert.equal(await page.getByText('결과 형식', { exact: true }).count(), 1);
    assert.equal(await page.getByText('영어 SRT', { exact: true }).count(), 1);
    assert.equal(await page.getByText('완료 후 3일', { exact: true }).count(), 1);
    assert.equal(
      await page.getByText('완료 파일은 3일 동안 보관되며, 요청 내역은 이 브라우저에만 남습니다.', { exact: true }).count(),
      1,
    );
    assert.equal(
      await page
        .getByRole('link', { name: '영어 SRT 다운로드' })
        .getAttribute('href'),
      `${API_ORIGINS[0]}/subtitles/jobs/${SUBTITLE_ID}/file`,
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 자막 요청 생명주기 상태의 tone과 반응형 overflow를 검증한다. */
async function verifySubtitleLifecycleStatusSurfaces() {
  /** 실제 자막 lifecycle에서 비교할 처리·terminal 상태. */
  const lifecycleStates = [
    {
      apiStatus: 'queued',
      expectedHeading: '작업 대기 중입니다',
      expectedTone: 'queued',
    },
    {
      apiStatus: 'extracting_audio',
      expectedHeading: '음성을 추출 중입니다',
      expectedTone: 'processing',
    },
    {
      apiStatus: 'transcribing',
      expectedHeading: '영어 SRT를 생성 중입니다',
      expectedTone: 'processing',
    },
    {
      apiStatus: 'completed',
      expectedHeading: '영어 자막 파일이 준비되었습니다',
      expectedTone: 'completed',
    },
    {
      apiStatus: 'failed',
      expectedHeading: '영어 SRT 생성에 실패했습니다',
      expectedTone: 'failed',
    },
    {
      apiStatus: 'expired',
      expectedHeading: '영어 SRT 보관 기간이 지났습니다',
      expectedTone: 'expired',
    },
  ];
  /** 상태 tone별 theme semantic color. */
  const expectedToneColors = {
    dark: {
      completed: 'rgb(143, 214, 160)',
      expired: 'rgb(92, 89, 85)',
      failed: 'rgb(255, 138, 128)',
      processing: 'rgb(169, 180, 242)',
      queued: 'rgb(179, 176, 172)',
    },
    light: {
      completed: 'rgb(53, 107, 67)',
      expired: 'rgb(200, 200, 200)',
      failed: 'rgb(198, 40, 40)',
      processing: 'rgb(75, 92, 206)',
      queued: 'rgb(104, 104, 104)',
    },
  };

  for (const width of [320, 390, 560, 561, 820, 821, 1280]) {
    for (const theme of ['light', 'dark']) {
      for (const lifecycleState of lifecycleStates) {
        /** 상태·theme·viewport를 독립적으로 확인할 browser context. */
        const context = await createContext({
          viewport: { height: width <= 821 ? 844 : 900, width },
        });
        /** 상태 surface를 확인할 page. */
        const { page, assertNoRuntimeErrors } = await createPage(context, {
          ignoreHttpErrors: true,
        });

        try {
          await page.addInitScript((preference) => {
            localStorage.setItem('mytube-extract-theme-preference', preference);
          }, theme);
          await page.route('https://upload.example/**', async (route) => {
            await route.fulfill({
              body: '',
              headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Expose-Headers': 'ETag',
                ETag: '"subtitle-lifecycle-part"',
              },
              status: 200,
            });
          });
          await routeApi(page, async ({ request, route, url }) => {
            if (url.pathname === '/health') {
              return fulfillJson(route, healthResponse());
            }
            if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
              return fulfillJson(route, {
                expiresAt: '2026-08-13T12:00:00.000Z',
                objectKey: 'source/subtitle-lifecycle.mp4',
                partSizeBytes: 1024,
                parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
                uploadId: 'subtitle-lifecycle-upload',
                uploadToken: 'subtitle-lifecycle-token',
              });
            }
            if (url.pathname === '/subtitles/uploads/complete') {
              return fulfillJson(
                route,
                subtitleJob(
                  SUBTITLE_ID,
                  lifecycleState.apiStatus === 'transcribing'
                    ? 'queued'
                    : lifecycleState.apiStatus,
                  {
                    fileName: 'a-very-long-original-video-file-name-for-subtitle-result.mp4',
                  progress: lifecycleState.apiStatus === 'queued' ? null : lifecycleState.apiStatus === 'completed' ? 100 : 60,
                    message:
                      lifecycleState.apiStatus === 'failed'
                        ? '자막 처리 중 긴 오류 안내가 표시되어도 조작 요소와 겹치지 않아야 합니다.'
                        : undefined,
                  },
                ),
              );
            }
            if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
              return fulfillJson(
                route,
                subtitleJob(SUBTITLE_ID, lifecycleState.apiStatus, {
                  fileName: 'a-very-long-original-video-file-name-for-subtitle-result.mp4',
                  progress: lifecycleState.apiStatus === 'queued' ? null : lifecycleState.apiStatus === 'completed' ? 100 : 60,
                  message:
                    lifecycleState.apiStatus === 'failed'
                      ? '자막 처리 중 긴 오류 안내가 표시되어도 조작 요소와 겹치지 않아야 합니다.'
                      : undefined,
                }),
              );
            }
            return fulfillJson(route, {}, 404);
          });

          await page.goto(`${staticServer.origin}/subtitles`);
          await page.locator('input[type="file"]').setInputFiles({
            buffer: Buffer.from('subtitle-lifecycle-video'),
            mimeType: 'video/mp4',
            name: 'subtitle-lifecycle.mp4',
          });
          const submit = page.getByRole('button', { name: '영어 SRT 생성' });
          await waitForEnabled(submit);
          await submit.click();
          await page.locator('.subtitle-status-panel').waitFor();
          await page
            .getByRole('heading', { name: lifecycleState.expectedHeading })
            .waitFor();

          /** 상태 panel과 문서가 viewport 안에 남는지 확인할 측정값. */
          const layoutMetrics = await page.evaluate(() => {
            /** 현재 자막 상태 panel. */
            const panel = document.querySelector('.subtitle-status-panel');
            /** 상태 아이콘. */
            const icon = document.querySelector('.subtitle-status-icon');
            /** 상태 설명. */
            const message = document.querySelector('.subtitle-status-head p');
            /** 완료 결과 action 영역. */
            const actions = document.querySelector('.subtitle-result-actions');
            /** 완료 결과 다운로드 control. */
            const download = document.querySelector('.subtitle-download-button');
            /** 요소의 viewport 사각형. */
            const toBox = (element) => {
              const rect = element?.getBoundingClientRect();
              return rect
                ? { bottom: rect.bottom, height: rect.height, left: rect.left, right: rect.right, top: rect.top, width: rect.width }
                : null;
            };

            return {
              actions: toBox(actions),
              document: {
                clientWidth: document.documentElement.clientWidth,
                scrollWidth: document.documentElement.scrollWidth,
              },
              download: toBox(download),
              icon: icon ? getComputedStyle(icon).borderTopColor : null,
              legacyStatusClassCount: document.querySelectorAll(
                '.console-panel, .status-panel, .status-head, .status-icon, .status-details, .result-actions, .download-button',
              ).length,
              message: toBox(message),
              panel: toBox(panel),
            };
          });

          assert.deepEqual(layoutMetrics.document, {
            clientWidth: width,
            scrollWidth: width,
          });
          assert.equal(layoutMetrics.legacyStatusClassCount, 0);
          assert.ok(layoutMetrics.panel);
          assert.ok(layoutMetrics.panel.left >= 0);
          assert.ok(layoutMetrics.panel.right <= width);
          assert.equal(
            layoutMetrics.icon,
            expectedToneColors[theme][lifecycleState.expectedTone],
          );
          assert.ok(layoutMetrics.message);

          if (lifecycleState.apiStatus === 'completed') {
            /** 긴 결과 파일명이 왼쪽 항목명을 한 글자씩 밀어내지 않는다. */
            const labelHeights = await page.locator('.subtitle-status-details dt').evaluateAll((labels) => labels.map((label) => {
              /** grid 행 전체가 아닌 실제 라벨 글자의 줄바꿈을 측정한다. */
              const range = document.createRange();
              range.selectNodeContents(label);
              return range.getBoundingClientRect().height;
            }));
            assert.ok(labelHeights.every((height) => height <= 24));
            assert.ok(layoutMetrics.actions);
            assert.ok(layoutMetrics.download);
            assert.ok(layoutMetrics.download.height >= 48);
            assert.equal(
              await page.getByText('영어 SRT 다운로드', { exact: true }).count(),
              1,
            );
          }

          if (['queued', 'extracting_audio', 'transcribing'].includes(lifecycleState.apiStatus)) {
            const stepTabs = page.locator('.subtitle-step-tabs .subtitle-step-tab');
            assert.equal(await stepTabs.count(), 0);
            assert.equal(await page.getByRole('progressbar').count(), lifecycleState.apiStatus === 'queued' ? 0 : 1);
          }

          if (process.env.WEB_SMOKE_SCREENSHOTS && width === 390) {
            await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/subtitle-${lifecycleState.apiStatus}-${theme}.png`, fullPage: true });
          }
          assertNoRuntimeErrors();
        } finally {
          await context.close();
        }
      }
    }
  }
}

/** 자막 요청 접수 중·중단의 고유 surface와 포커스 복귀를 검증한다. */
async function verifySubtitleAcceptanceAndCancellationSurfaces() {
  /** 접수 중 상태를 비교할 대표 폭과 테마. */
  for (const width of [320, 390, 1280]) {
    for (const theme of ['light', 'dark']) {
      const context = await createContext({
        viewport: { height: width <= 821 ? 844 : 900, width },
      });
      const { page, assertNoRuntimeErrors } = await createPage(context, {
        ignoreHttpErrors: true,
      });
      let releaseUploadInit;
      let uploadInitStarted;
      let completeCalls = 0;
      let abortCalls = 0;
      const uploadInitGate = new Promise((resolve) => {
        releaseUploadInit = resolve;
      });
      const uploadInitStartedPromise = new Promise((resolve) => {
        uploadInitStarted = resolve;
      });

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem('mytube-extract-theme-preference', preference);
        }, theme);
        await routeApi(page, async ({ request, route, url }) => {
          if (url.pathname === '/health') {
            return fulfillJson(route, healthResponse());
          }
          if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
            uploadInitStarted();
            await uploadInitGate;
            try {
              return await fulfillJson(route, {
                expiresAt: '2026-08-13T12:00:00.000Z',
                objectKey: 'source/subtitle-accepting.mp4',
                partSizeBytes: 1024,
                parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
                uploadId: 'subtitle-accepting-upload',
                uploadToken: 'subtitle-accepting-token',
              });
            } catch {
              return undefined;
            }
          }
          if (url.pathname === '/subtitles/uploads/abort') {
            abortCalls += 1;
            return fulfillJson(route, {});
          }
          if (url.pathname === '/subtitles/uploads/complete') {
            completeCalls += 1;
          }
          return fulfillJson(route, {}, 404);
        });

        await page.goto(`${staticServer.origin}/subtitles`);
        await page.locator('input[type="file"]').setInputFiles({
          buffer: Buffer.from('subtitle-accepting-video'),
          mimeType: 'video/mp4',
          name: 'subtitle-accepting-video.mp4',
        });
        const submit = page.getByRole('button', { name: '영어 SRT 생성' });
        await waitForEnabled(submit);
        await submit.click();
        await uploadInitStartedPromise;
        await page
          .getByRole('heading', { name: '영어 SRT 생성 요청을 준비하고 있습니다' })
          .waitFor();

        /** 접수 중 panel과 navigation이 동일한 surface를 사용하는지 확인한다. */
        const acceptingMetrics = await page.evaluate(() => {
          /** 접수 중 상태 panel. */
          const panel = document.querySelector('.subtitle-status-panel');
          /** 접수 중 상태 아이콘. */
          const icon = document.querySelector('.subtitle-status-icon');

          return {
            document: {
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
            },
            icon: icon ? getComputedStyle(icon).borderTopColor : null,
            panel: panel ? panel.getBoundingClientRect().toJSON() : null,
            progress: document.querySelector('progress'),
            steps: document.querySelector('.subtitle-step-tabs'),
          };
        });
        assert.deepEqual(acceptingMetrics.document, {
          clientWidth: width,
          scrollWidth: width,
        });
        assert.equal(acceptingMetrics.icon, theme === 'dark' ? 'rgb(169, 180, 242)' : 'rgb(75, 92, 206)');
        assert.ok(acceptingMetrics.panel);
        assert.equal(acceptingMetrics.steps, null);
        assert.equal(acceptingMetrics.progress, null);
        assert.equal(
          await page.getByRole('link', { name: '요청 내역' }).getAttribute('aria-disabled'),
          'true',
        );

        await page.getByRole('button', { name: '요청 취소' }).click();
        const picker = page.getByRole('button', {
          name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
        });
        await picker.waitFor();
        await waitForCondition(async () =>
          picker.evaluate((element) => document.activeElement === element),
        );
        assert.equal(await page.getByText('subtitle-accepting-video.mp4', { exact: true }).count(), 1);
        assert.equal(await page.getByRole('button', { name: '요청 취소' }).count(), 0);
        assert.equal(completeCalls, 0);
        assert.equal(abortCalls, 0);
        releaseUploadInit();
        await page.waitForTimeout(100);
        assertNoRuntimeErrors();
      } finally {
        releaseUploadInit?.();
        await context.close();
      }
    }
  }
}

/** 자막 접수증 저장 실패 뒤에도 현재 job의 요청 내역 deep link를 보존하는지 검증한다. */
async function verifySubtitleReceiptStorageFallback() {
  /** 접수증 저장 실패를 재현할 독립 browser context. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** 저장 실패 복구 흐름을 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await page.addInitScript((receiptPrefix) => {
      /** browser storage의 원래 setItem 구현. */
      const setItem = Storage.prototype.setItem;

      Storage.prototype.setItem = function blockReceiptWrite(key, value) {
        if (key.startsWith(receiptPrefix)) {
          throw new DOMException('Receipt storage is disabled.', 'SecurityError');
        }

        return setItem.call(this, key, value);
      };
    }, RECEIPT_PREFIX);
    await page.route('https://upload.example/**', async (route) => {
      await route.fulfill({
        body: '',
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'ETag',
          ETag: '"subtitle-fallback-part"',
        },
        status: 200,
      });
    });
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
        return fulfillJson(route, {
          expiresAt: '2026-08-13T12:00:00.000Z',
          objectKey: 'source/video.mp4',
          partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
          uploadId: 'upload-fallback-1',
          uploadToken: 'token-fallback-1',
        });
      }
      if (url.pathname === '/subtitles/uploads/complete') {
        return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'queued'));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'completed'));
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    await page.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.from('fake-video'),
      mimeType: 'video/mp4',
      name: 'storage-fallback-video.mp4',
    });
    /** 저장 실패 흐름에서 사용할 영어 SRT 생성 button. */
    const submit = page.getByRole('button', { name: '영어 SRT 생성' });
    await waitForEnabled(submit);
    await submit.click();
    await page.getByRole('heading', { name: '영어 자막 파일이 준비되었습니다' }).waitFor();
    await page
      .getByText('요청 내역 저장에 실패했지만 현재 작업은 계속 확인할 수 있습니다.', { exact: true })
      // 같은 문구를 담은 스크린리더 전용 공지 영역이 아니라 화면에 보이는 안내를 확인한다.
      .and(page.locator(':not(.visually-hidden)'))
      .waitFor();

    /** 저장 실패 job을 가리키는 요청 내역 deep link. */
    const historyLink = page.getByRole('link', { name: '요청 내역' }).first();
    assert.equal(
      await historyLink.getAttribute('href'),
      `/history?kind=subtitle&jobId=${SUBTITLE_OTHER_ID}`,
    );
    await historyLink.click();
    await page.getByRole('heading', { name: '요청 내역' }).waitFor();
    assert.equal(await page.locator('.history-item').count(), 1);
    assert.equal(new URL(page.url()).searchParams.get('jobId'), SUBTITLE_OTHER_ID);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 자막 multipart 업로드를 취소하고 cleanup·파일 유지·navigation 경계를 확인한다. */
async function verifySubtitleRequestCancellation() {
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  const { page, assertNoRuntimeErrors } = await createPage(context, {
    ignoreHttpErrors: true,
  });
  let releaseUpload;
  let uploadStarted;
  let completeCalls = 0;
  let abortCalls = 0;
  let cancelCalls = 0;
  const uploadStartedPromise = new Promise((resolve) => {
    uploadStarted = resolve;
  });
  const uploadGate = new Promise((resolve) => {
    releaseUpload = resolve;
  });

  try {
    await page.route('https://upload.example/**', async (route) => {
      uploadStarted();
      await uploadGate;
      try {
        await route.fulfill({
          body: '',
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'ETag',
            ETag: '"part-1"',
          },
          status: 200,
        });
      } catch {
        // 취소된 browser fetch가 route 응답을 무시하는 것은 정상적인 경계다.
      }
    });
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
        return fulfillJson(route, {
          expiresAt: '2026-08-13T12:00:00.000Z',
          objectKey: 'source/video.mp4',
          partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
          uploadId: 'upload-1',
          uploadToken: 'token-1',
        });
      }
      if (url.pathname === '/subtitles/uploads/complete') {
        completeCalls += 1;
        return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'queued'));
      }
      if (url.pathname === '/subtitles/uploads/abort') {
        abortCalls += 1;
        return fulfillJson(route, {});
      }
      if (url.pathname.includes('/cancel')) {
        cancelCalls += 1;
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    await page.locator('input[type="file"]').setInputFiles({
      buffer: Buffer.from('fake-video'),
      mimeType: 'video/mp4',
      name: 'cancel-video.mp4',
    });
    const submit = page.getByRole('button', { name: '영어 SRT 생성' });
    await waitForEnabled(submit);
    await submit.click();
    await uploadStartedPromise;
    await page.getByRole('heading', { name: '원본 영상을 업로드 중입니다' }).waitFor();

    await page.getByRole('button', { name: '요청 취소' }).click();
    await page.getByRole('heading', { name: '자막 추출' }).waitFor();
    const picker = page.getByRole('button', {
      name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
    });
    await waitForCondition(async () =>
      picker.evaluate((element) => document.activeElement === element),
    );
    assert.equal(await page.getByText('cancel-video.mp4', { exact: true }).count(), 1);
    await page
      .getByText('요청을 중단했습니다. 선택한 파일과 처리 방식은 그대로입니다. 다시 요청할 수 있습니다.', {
        exact: true,
      })
      // 같은 문구를 담은 스크린리더 전용 공지 영역이 아니라 화면에 보이는 안내를 확인한다.
      .and(page.locator(':not(.visually-hidden)'))
      .waitFor();
    await waitForCondition(async () => abortCalls === 1);
    assert.equal(completeCalls, 0);
    assert.equal(cancelCalls, 0);
    assert.equal(await receiptCount(page), 0);
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByRole('link', { name: '자막 추출', exact: true }).click();
    await page.getByText('cancel-video.mp4', { exact: true }).waitFor();
    for (const link of await page.locator('nav[aria-label="주요 메뉴"]:visible a').all()) {
      assert.equal(await link.getAttribute('aria-disabled'), null);
    }
    assert.equal(await page.getByRole('button', { name: '요청 취소' }).count(), 0);

    releaseUpload();
    await page.waitForTimeout(100);
    assertNoRuntimeErrors();
  } finally {
    releaseUpload?.();
    await context.close();
  }
}

/** U/F 키가 요청 control로 포커스를 이동시키지 않고 URL에는 일반 문자로 입력되는지 확인한다. */
async function verifyRequestShortcuts() {
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    const sourceUrl = page.getByLabel('YouTube URL');
    await sourceUrl.waitFor();
    await page.evaluate(() => {
      document.body.tabIndex = -1;
      document.body.focus();
    });
    await page.keyboard.press('u');
    assert.equal(
      await sourceUrl.evaluate((element) => document.activeElement === element),
      false,
    );
    await sourceUrl.fill('https://youtu.be/abc123_DEF0');
    await page.keyboard.press('u');
    assert.equal(await sourceUrl.inputValue(), 'https://youtu.be/abc123_DEF0u');
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press('Control+u');
    assert.equal(
      await sourceUrl.evaluate((element) => document.activeElement === element),
      false,
    );
    assert.equal(new URL(page.url()).pathname, '/video');

    await page.goto(`${staticServer.origin}/subtitles`);
    const picker = page.getByRole('button', {
      name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
    });
    await picker.waitFor();
    await page.evaluate(() => {
      document.body.tabIndex = -1;
      document.body.focus();
    });
    await page.keyboard.press('f');
    assert.equal(
      await picker.evaluate((element) => document.activeElement === element),
      false,
    );
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press('Control+f');
    assert.equal(
      await picker.evaluate((element) => document.activeElement === element),
      false,
    );
    assert.equal(new URL(page.url()).pathname, '/subtitles');
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 390×844 기본 화면에서 제출 조작 전체가 탭 위에 보이는지 확인한다. */
async function assertSubtitleSubmitVisible(page) {
  await documentFontsReady(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  /** 최초 화면의 제출 버튼과 하단 탭 좌표. */
  const metrics = await page.evaluate(() => ({
    top: document.querySelector('.subtitle-submit-button').getBoundingClientRect().top,
    bottom: document.querySelector('.subtitle-submit-button').getBoundingClientRect().bottom,
    tabTop: document.querySelector('.bottom-tab-bar').getBoundingClientRect().top,
    height: window.innerHeight,
  }));
  assert.ok(metrics.top >= 0 && metrics.bottom <= Math.min(metrics.tabTop, metrics.height), JSON.stringify(metrics));
}

/** 자막 처리 방식 설명과 처리 단계의 반응형 표시를 검증한다. */
async function verifySubtitleProcessingChoice() {
  /** 선택 화면과 처리 화면을 확인할 모바일·데스크톱 viewport 폭. */
  for (const width of [320, 390, 820, 821, 1280]) {
    /** 각 viewport에서 확인할 theme preference. */
    for (const theme of ['light', 'dark']) {
      /** viewport·theme별 자막 처리 방식 검증 context. */
      const context = await createContext({
        viewport: { height: width <= 820 ? 844 : 900, width },
      });
      /** 자막 처리 방식 검증 page. */
      const { page, assertNoRuntimeErrors } = await createPage(context);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem('mytube-extract-theme-preference', preference);
        }, theme);
        await page.route('https://upload.example/**', async (route) => {
          await route.fulfill({
            body: '',
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Expose-Headers': 'ETag',
              ETag: '"part-1"',
            },
            status: 200,
          });
        });
        await routeApi(page, async ({ request, route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
            assert.equal(request.postDataJSON().whisperModel, 'small_en');
            return fulfillJson(route, {
              expiresAt: '2026-08-13T12:00:00.000Z',
              objectKey: 'source/video.mp4',
              partSizeBytes: 1024,
              parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/part-1' }],
              uploadId: 'upload-1',
              uploadToken: 'token-1',
            });
          }
          if (url.pathname === '/subtitles/uploads/complete') {
            return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'queued'));
          }
          if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
            return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'transcribing'));
          }
          return fulfillJson(route, {}, 404);
        });

        await page.goto(`${staticServer.origin}/subtitles`);
        await page.getByRole('heading', { name: '자막 추출' }).waitFor();
        await page.locator('.subtitle-form').waitFor();
        assert.equal(
          await page.evaluate(() => document.documentElement.dataset.theme),
          theme,
        );

      /** 자막 입력 흐름과 readiness 보조 영역의 DOM 위치. */
      const documentOrder = await page.evaluate(() => {
        /** 자막 요청 주 작업 영역. */
        const panel = document.querySelector('.subtitle-request-panel');
        /** 자막 요청 입력 흐름. */
        const form = document.querySelector('.subtitle-form');
        /** 파일 선택 control. */
        const picker = form?.querySelector('.subtitle-dropzone');
        /** 처리 방식 선택 fieldset. */
        const processingMethod = form?.querySelector('.subtitle-processing-method');
        /** 영어 SRT 생성 주요 동작. */
        const submit = form?.querySelector('.subtitle-submit-button');
        /** 입력 흐름 뒤에 표시하는 readiness 보조 영역. */
        const readiness = panel?.querySelector('.worker-health-status');
        /** 전체 문서에서 요소의 읽기 위치를 반환한다. */
        const getDocumentIndex = (element) =>
          element ? [...document.querySelectorAll('*')].indexOf(element) : -1;

        return {
          formContainsReadiness: Boolean(form && readiness && form.contains(readiness)),
          indexes: [picker, processingMethod, submit].map(getDocumentIndex),
        };
      });
      assert.equal(documentOrder.formContainsReadiness, false);
      assert.ok(documentOrder.indexes.every((index) => index >= 0));
      assert.ok(
        documentOrder.indexes.every(
          (index, position, indexes) => position === 0 || indexes[position - 1] < index,
        ),
      );

      /** 사용자 언어로 설명하는 처리 방식 fieldset. */
      const processingMethod = page.locator('.subtitle-processing-method');
      /** 두 처리 방식 radio. */
      const processingOptions = processingMethod.locator('.subtitle-processing-option');
      const speedOption = page.getByRole('radio', { name: /속도 우선/ });
      const accuracyOption = page.getByRole('radio', { name: /정확도 우선/ });

      assert.equal(await processingMethod.locator('legend').innerText(), '처리 방식');
      assert.equal(await processingOptions.count(), 2);
      assert.equal(await speedOption.isChecked(), true);
      /** 현재 테마가 자막 입력 control에 적용해야 하는 semantic 색상. */
      const expectedSubtitleInputTheme = theme === 'dark'
        ? {
            action: 'rgb(242, 240, 238)',
            border: 'rgb(133, 133, 133)',
            danger: 'rgb(255, 138, 128)',
            disabled: 'rgb(179, 176, 172)', // 비활성 주요 버튼 라벨은 읽을 수 있는 보조 텍스트색이다.
            onAction: 'rgb(24, 25, 27)',
            surface: 'rgb(32, 33, 36)',
            surfaceAlt: 'rgb(41, 42, 45)',
            textPrimary: 'rgb(242, 240, 238)',
            textSecondary: 'rgb(179, 176, 172)',
          }
        : {
            action: 'rgb(72, 72, 72)',
            border: 'rgb(133, 133, 133)',
            danger: 'rgb(198, 40, 40)',
            disabled: 'rgb(104, 104, 104)', // 비활성 주요 버튼 라벨은 읽을 수 있는 보조 텍스트색이다.
            onAction: 'rgb(255, 255, 255)',
            surface: 'rgb(248, 248, 248)',
            surfaceAlt: 'rgb(239, 239, 239)',
            textPrimary: 'rgb(72, 72, 72)',
            textSecondary: 'rgb(104, 104, 104)',
          };
      /** 자막 입력 control의 초기 computed style을 읽는다. */
      const initialInputStyles = await page.evaluate(() => {
        /** 파일 선택 control. */
        const dropzone = document.querySelector('.subtitle-dropzone');
        /** 처리 방식 선택지. */
        const processingOptions = [...document.querySelectorAll('.subtitle-processing-option')];
        /** 제출 button. */
        const submit = document.querySelector('.subtitle-submit-button');
        /** 선택지 style을 직렬화한다. */
        const serializeOption = (element) => {
          const style = getComputedStyle(element);
          return {
            borderColor: style.borderTopColor,
            textColor: style.color,
            textDecoration: style.textDecorationLine,
          };
        };
        /** 제출 button style을 직렬화한다. */
        const submitStyle = getComputedStyle(submit);
        /** 파일 선택 control style을 직렬화한다. */
        const dropzoneStyle = getComputedStyle(dropzone);

        return {
          dropzone: {
            backgroundColor: dropzoneStyle.backgroundColor,
            borderColor: dropzoneStyle.borderTopColor,
            borderRadius: dropzoneStyle.borderTopLeftRadius,
            borderStyle: dropzoneStyle.borderTopStyle,
            color: dropzoneStyle.color,
            hintColor: getComputedStyle(dropzone?.querySelector('span')).color,
            hintFontSize: getComputedStyle(dropzone?.querySelector('span')).fontSize,
            primaryCopyColor: getComputedStyle(dropzone?.querySelector('strong')).color,
            primaryCopyFontSize: getComputedStyle(dropzone?.querySelector('strong')).fontSize,
          },
          options: processingOptions.map(serializeOption),
          submit: {
            backgroundColor: submitStyle.backgroundColor,
            borderColor: submitStyle.borderTopColor,
            boxShadow: submitStyle.boxShadow,
            color: submitStyle.color,
          },
        };
      });
      assert.deepEqual(initialInputStyles.dropzone, {
        backgroundColor: expectedSubtitleInputTheme.surfaceAlt,
        borderColor: expectedSubtitleInputTheme.border,
        borderRadius: '12px',
        borderStyle: 'dashed',
        color: expectedSubtitleInputTheme.textSecondary,
        hintColor: expectedSubtitleInputTheme.textSecondary,
        hintFontSize: '14px',
        primaryCopyColor: expectedSubtitleInputTheme.textPrimary,
        primaryCopyFontSize: '16px',
      });
      assert.equal(initialInputStyles.options[0].borderColor, expectedSubtitleInputTheme.action);
      assert.equal(initialInputStyles.options[0].textColor, expectedSubtitleInputTheme.textPrimary);
      assert.equal(initialInputStyles.options[0].textDecoration, 'underline');
      assert.equal(initialInputStyles.options[1].borderColor, expectedSubtitleInputTheme.border);
      assert.equal(initialInputStyles.options[1].textColor, expectedSubtitleInputTheme.textSecondary);
      assert.equal(initialInputStyles.options[1].textDecoration, 'none');
      assert.equal(initialInputStyles.submit.backgroundColor, expectedSubtitleInputTheme.surfaceAlt);
      assert.equal(initialInputStyles.submit.borderColor, expectedSubtitleInputTheme.border);
      assert.doesNotMatch(initialInputStyles.submit.boxShadow, /2px 8px/);
      assert.equal(initialInputStyles.submit.color, expectedSubtitleInputTheme.disabled);
      await dispatchSubtitleFileDrop(page, page.locator('.subtitle-dropzone'), {
        mimeType: 'text/plain',
        name: 'invalid-video.txt',
      });
      await page
        .getByText(REJECTED_SUBTITLE_DROP_MESSAGE, { exact: true })
        .waitFor();
      /** 잘못된 파일 입력에 적용된 danger 색상. */
      const invalidInputStyles = await page.evaluate(() => ({
        dropzoneBorder: getComputedStyle(document.querySelector('.subtitle-dropzone')).borderTopColor,
        feedbackColor: getComputedStyle(document.querySelector('#subtitle-file-feedback')).color,
      }));
      assert.deepEqual(invalidInputStyles, {
        dropzoneBorder: expectedSubtitleInputTheme.danger,
        feedbackColor: expectedSubtitleInputTheme.danger,
      });
      assert.equal(await page.locator('.selected-file-row').count(), 0);
      assert.equal(
        await page.getByRole('button', { name: '영어 SRT 생성' }).isDisabled(),
        true,
      );
      await accuracyOption.check();
      assert.equal(await accuracyOption.isChecked(), true);
      /** 두 번째 처리 방식 선택 후의 selected state style. */
      const selectedProcessingStyles = await processingOptions.evaluateAll((options) =>
        options.map((option) => {
          const style = getComputedStyle(option);
          return {
            borderColor: style.borderTopColor,
            textColor: style.color,
            textDecoration: style.textDecorationLine,
          };
        }),
      );
      assert.equal(selectedProcessingStyles[0].borderColor, expectedSubtitleInputTheme.border);
      assert.equal(selectedProcessingStyles[0].textDecoration, 'none');
      assert.equal(selectedProcessingStyles[1].borderColor, expectedSubtitleInputTheme.action);
      assert.equal(selectedProcessingStyles[1].textColor, expectedSubtitleInputTheme.textPrimary);
      assert.equal(selectedProcessingStyles[1].textDecoration, 'underline');
      assert.equal(await page.getByText('파일의 음성을 영어 자막 파일(SRT)로 만들 처리 방향을 선택하세요.', { exact: true }).count(), 1);
      assert.equal(await page.getByText('파일을 빠르게 영어 자막으로 만들고 싶을 때', { exact: true }).count(), 1);
      assert.equal(await page.getByText('음성을 더 꼼꼼하게 영어 자막으로 옮기고 싶을 때', { exact: true }).count(), 1);
      assert.equal(await page.getByText(/예상 처리 시간/, { exact: false }).count(), 0);
      assert.equal(await page.getByText(/R2/, { exact: false }).count(), 0);
      /** 접힌 기술 처리 정보 disclosure. */
      const processingDetails = page.locator('.subtitle-processing-method__details');
      const processingSummary = processingDetails.locator('summary');
      assert.equal(await processingDetails.getAttribute('open'), null);
      assert.equal(await processingSummary.innerText(), '기술적인 처리 정보');
      assert.ok((await processingSummary.boundingBox())?.height >= 44);
      assert.equal(
        await processingSummary.evaluate((element) =>
          getComputedStyle(element, '::after').transitionDuration,
        ),
        '0s',
      );
      assert.equal(await processingDetails.getByText('속도 우선: base.en · 상대적으로 빠른 처리', { exact: true }).isVisible(), false);
      assert.equal(await processingDetails.getByText('정확도 우선: small.en · 인식 정확도를 우선하는 처리', { exact: true }).isVisible(), false);
      await processingSummary.focus();
      await page.keyboard.press('Enter');
      await processingDetails.getByText('영어 전용 자막은 로컬 Whisper로 처리합니다.', { exact: true }).waitFor();
      assert.equal(await processingDetails.getAttribute('open'), '');
      assert.equal(await processingDetails.getByText('속도 우선: base.en · 상대적으로 빠른 처리', { exact: true }).isVisible(), true);
      await processingSummary.press('Space');
      assert.equal(await processingDetails.getAttribute('open'), null);
      await processingSummary.click();
      assert.equal(await processingDetails.getAttribute('open'), '');
      assert.ok(
        await page.evaluate(() => {
          /** 첫 처리 방식의 사용자 중심 설명. */
          const description = document.querySelector(
            '.subtitle-processing-option__description',
          );
          /** 처리 방식 disclosure. */
          const technical = document.querySelector(
            '.subtitle-processing-method__details',
          );

          return Boolean(
            description &&
              technical &&
              description.compareDocumentPosition(technical) &
                Node.DOCUMENT_POSITION_FOLLOWING,
          );
        }),
      );
      await processingSummary.click();
      assert.equal(await processingDetails.getAttribute('open'), null);
      /** 처리 방식 선택지의 실제 grid 열 위치. */
      const processingOptionLefts = await processingOptions.evaluateAll((options) =>
        options.map((option) => Math.round(option.getBoundingClientRect().left)),
      );
      assert.deepEqual(new Set(processingOptionLefts).size, 1);
      assert.ok(
        (await processingOptions.evaluateAll((options) => options.map((option) => {
          const rect = option.getBoundingClientRect();
          return { height: rect.height, left: rect.left, right: rect.right };
        }))).every(
          (option) => option.height >= 44 && option.left >= 0 && option.right <= width,
        ),
      );

      /** 자막 요청의 밀도와 fixed 하단 내비게이션 여유를 측정한다. */
      const layoutMetrics = await page.evaluate(() => {
        /** 자막 요청 주 작업 영역. */
        const panel = document.querySelector('.subtitle-request-panel');
        /** 파일 선택 control. */
        const dropzone = document.querySelector('.subtitle-dropzone');
        /** 주요 요청 동작. */
        const submit = document.querySelector('.subtitle-form .subtitle-submit-button');
        /** readiness 보조 영역. */
        const readiness = document.querySelector('.worker-health-status');
        /** 처리 방식 fieldset. */
        const processingMethod = document.querySelector('.subtitle-processing-method');
        /** 현재 viewport에서 보이는 주요 navigation. */
        const visibleNavigation = [...document.querySelectorAll('nav[aria-label="주요 메뉴"]')]
          .find((element) => element.getClientRects().length > 0);
        /** 요소의 viewport 영역을 직렬화한다. */
        const toBox = (element) => {
          /** 요소의 viewport 사각형. */
          const rect = element?.getBoundingClientRect();
          return rect
            ? { bottom: rect.bottom, height: rect.height, left: rect.left, right: rect.right, top: rect.top, width: rect.width }
            : null;
        };

        return {
          document: {
            clientWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
          },
          dropzone: toBox(dropzone),
          navigation: toBox(visibleNavigation),
          options: [...document.querySelectorAll('.subtitle-processing-option')].map(toBox),
          panel: {
            backgroundColor: panel ? getComputedStyle(panel).backgroundColor : null,
            borderTopWidth: panel ? getComputedStyle(panel).borderTopWidth : null,
            boxShadow: panel ? getComputedStyle(panel).boxShadow : null,
          },
          processingMethod: toBox(processingMethod),
          readiness: toBox(readiness),
          submit: toBox(submit),
        };
      });
      assert.deepEqual(layoutMetrics.document, {
        clientWidth: width,
        scrollWidth: width,
      });
      assert.equal(layoutMetrics.panel.borderTopWidth, '0px');
      assert.equal(layoutMetrics.panel.boxShadow, 'none');
      assert.equal(layoutMetrics.panel.backgroundColor, 'rgba(0, 0, 0, 0)');
      assert.ok(layoutMetrics.dropzone);
      assert.ok(layoutMetrics.dropzone.height >= 44);
      assert.ok(layoutMetrics.dropzone.height < 220);
      assert.ok(layoutMetrics.processingMethod);
      assert.ok(layoutMetrics.options.every((option) => option.width === layoutMetrics.processingMethod.width));
      assert.ok(layoutMetrics.options.every((option) => option.left >= 0 && option.right <= width));
      assert.equal(layoutMetrics.readiness, null);
      assert.ok(layoutMetrics.submit);
      assert.ok(layoutMetrics.submit.height >= 48);
      assert.equal(await page.locator('.submit-disabled-reason').count(), 0);
      assert.equal(
        await page.locator('.subtitle-dropzone').getAttribute('aria-describedby'),
        'subtitle-file-feedback',
      );
      if (width <= 820) {
        assert.ok(layoutMetrics.navigation);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        /** 문서 끝에서 fixed navigation 위로 올라온 제출·readiness 영역. */
        const scrolledMetrics = await page.evaluate(() => {
          /** 현재 주요 navigation. */
          const navigation = [...document.querySelectorAll('nav[aria-label="주요 메뉴"]')]
            .find((element) => element.getClientRects().length > 0);
          /** 제출 button. */
          const submit = document.querySelector('.subtitle-form .subtitle-submit-button');
          /** 마지막 서비스 상태 영역. */
          const readiness = document.querySelector('.worker-health-status');
          return {
            navigationTop: navigation?.getBoundingClientRect().top,
            readinessBottom: readiness?.getBoundingClientRect().bottom,
            submitBottom: submit?.getBoundingClientRect().bottom,
          };
        });
        assert.ok(scrolledMetrics.navigationTop !== undefined);
        assert.ok(scrolledMetrics.submitBottom !== undefined);
        assert.ok(scrolledMetrics.submitBottom <= scrolledMetrics.navigationTop);
      }

      if (width === 390) await assertSubtitleSubmitVisible(page);
      /** 처리 방식 선택 후 영어 SRT 생성 요청. */
      const submit = page.getByRole('button', { name: '영어 SRT 생성' });
      await page.locator('input[type="file"]').setInputFiles({
        buffer: Buffer.from('fake-video'),
        mimeType: 'video/mp4',
        name: 'sample.mp4',
      });
      await waitForEnabled(submit);
      /** 파일 변경의 접근성 이름과 선택 파일 설명을 확인한다. */
      const change = page.getByRole('button', { name: '파일 변경 (로컬 영상 파일)', exact: true });
      assert.equal(await change.getAttribute('aria-describedby'), 'subtitle-selected-file');
      assert.match(await page.locator('#subtitle-selected-file').innerText(), /sample.mp4/);
      if (width === 390) await assertSubtitleSubmitVisible(page);
      if (process.env.WEB_SMOKE_SCREENSHOTS) {
        await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/subtitle-selected-${width}-${theme}.png`, fullPage: true });
      }
      const enabledSubmitStyles = await submit.evaluate((element) => {
        /** 활성 제출 button style. */
        const style = getComputedStyle(element);
        return {
          backgroundColor: style.backgroundColor,
          boxShadow: style.boxShadow,
          color: style.color,
        };
      });
      assert.equal(enabledSubmitStyles.backgroundColor, expectedSubtitleInputTheme.action);
      assert.match(enabledSubmitStyles.boxShadow, /2px 8px/);
      assert.equal(enabledSubmitStyles.color, expectedSubtitleInputTheme.onAction);
      /** 선택한 파일을 지우는 실제 조작 영역. */
      const clearSelectedFileButton = page.getByRole('button', { name: '지우기', exact: true });
      const clearSelectedFileBox = await clearSelectedFileButton.boundingBox();
      assert.ok(clearSelectedFileBox && clearSelectedFileBox.width >= 44 && clearSelectedFileBox.height >= 44);
      await waitForEnabled(submit);
      await submit.click();
      await page.getByRole('heading', { name: '영어 SRT를 생성 중입니다', exact: true }).waitFor();
      assert.equal(await page.locator('.request-flow').count(), 0);
      assert.equal(await page.locator('.subtitle-step-tabs').count(), 0);
      assert.equal(await page.getByRole('progressbar').getAttribute('value'), '0');
      assert.deepEqual(
        await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        })),
        { clientWidth: width, scrollWidth: width },
      );
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }
  }
}

/** 자막 파일 선택 control의 접근성·클릭·키보드·drag-and-drop 경로를 검증한다. */
async function verifySubtitleFilePicker() {
  /** 파일 선택 route의 독립 browser context. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** 합성 파일의 media metadata resource 경고만 제외하고 JS 오류는 계속 검사한다. */
  const { page, assertNoRuntimeErrors } = await createPage(context, {
    ignoreConsoleError: (message) =>
      message === 'Failed to load resource: net::ERR_FILE_NOT_FOUND' ||
      message ===
        'Failed to load resource: the server responded with a status of 413 (Payload Too Large)',
  });
  /** 브라우저에서 선택할 파일의 accessible name. */
  const pickerLabel = /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/;

  try {
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads') {
        return fulfillJson(route, { message: 'too large' }, 413);
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    await page.getByRole('heading', { name: '자막 추출' }).waitFor();
    await page.locator('.subtitle-form').waitFor();

    /** 접근성 트리와 tab 순서에 남아야 하는 유일한 파일 선택 control. */
    const picker = page.getByRole('button', { name: pickerLabel });
    /** 프로그램matic file input. */
    const fileInput = page.locator('input[type="file"]');
    /** 파일 선택 후 화면에 유지되는 파일 메타정보. */
    const selectedFileMeta = page.getByText('1KB', { exact: true });

    assert.equal(await picker.count(), 1);
    assert.equal(await fileInput.count(), 1);
    assert.equal(await fileInput.isVisible(), false);
    assert.equal(await fileInput.getAttribute('aria-hidden'), 'true');
    assert.equal(await fileInput.getAttribute('tabindex'), '-1');
    assert.equal(
      await fileInput.evaluate((element) => element.tabIndex),
      -1,
    );
    await page.evaluate(() => {
      /** 탭 순회 검증용 파일 input focus marker. */
      const input = document.querySelector('input[type="file"]');
      input?.addEventListener('focus', () => {
        input.dataset.focusedByKeyboard = 'true';
      });
      input?.removeAttribute('data-focused-by-keyboard');
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null)?.blur();
    });
    /** 파일 picker 다음에 오는 첫 처리 방식 radio. */
    const firstModelRadio = page.getByRole('radio', { name: '속도 우선' });
    await picker.focus();
    // 유일한 파일 picker 다음에는 첫 처리 방식 radio가 온다.
    await page.keyboard.press('Tab');
    assert.equal(
      await firstModelRadio.evaluate(
        (element) => document.activeElement === element,
      ),
      true,
    );

    await page.evaluate(() => {
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null)?.blur();
    });
    // 전체 tab 순회에서도 프로그램matic input이 focus target으로 노출되지 않는다.
    /** 현재 tab 순회 횟수. */
    for (let index = 0; index < 32; index += 1) {
      await page.keyboard.press('Tab');
    }
    assert.equal(
      await fileInput.getAttribute('data-focused-by-keyboard'),
      null,
    );

    await chooseSubtitleFileThroughPicker(page, picker, 'click', {
      buffer: Buffer.from('mp4-video'),
      mimeType: 'video/mp4',
      name: 'click-video.mp4',
    });
    await page.getByText('click-video.mp4', { exact: true }).waitFor();

    await chooseSubtitleFileThroughPicker(page, picker, 'Enter', {
      buffer: Buffer.from('webm-video'),
      mimeType: 'video/webm',
      name: 'keyboard-video.webm',
    });
    await page.getByText('keyboard-video.webm', { exact: true }).waitFor();

    await chooseSubtitleFileThroughPicker(page, picker, 'Space', {
      buffer: Buffer.from('mov-video'),
      mimeType: 'video/quicktime',
      name: 'space-video.mov',
    });
    await page.getByText('space-video.mov', { exact: true }).waitFor();
    await selectedFileMeta.waitFor();
    assert.equal(
      await picker.evaluate((element) => element.matches(':focus-visible')),
      true,
    );

    /** drop 이벤트를 허용하는 dragover 동작. */
    const dragOverPrevented = await picker.evaluate((element) => {
      /** 테스트용 dragover 이벤트. */
      const event = new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    });
    assert.equal(dragOverPrevented, true);

    /** drag-and-drop으로 선택할 세 가지 지원 영상 형식. */
    const droppedFiles = [
      { mimeType: 'video/mp4', name: 'dropped-video.mp4' },
      { mimeType: 'video/quicktime', name: 'dropped-video.mov' },
      { mimeType: 'video/webm', name: 'dropped-video.webm' },
    ];
    // 각 지원 형식을 같은 dropzone 경로로 차례로 선택한다.
    /** 현재 drop할 지원 영상 형식. */
    for (const droppedFile of droppedFiles) {
      await dispatchSubtitleFileDrop(page, picker, droppedFile);
      await page.getByText(droppedFile.name, { exact: true }).waitFor();
    }
    assert.equal(
      await page.getByRole('button', { name: '영어 SRT 생성' }).isDisabled(),
      false,
    );

    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'text/plain',
      name: 'invalid-video.txt',
    });
    await page
      .locator('#subtitle-file-feedback')
      .getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();
    assert.equal(await page.locator('.field.has-error').count(), 1);
    assert.equal(
      await page.getByRole('button', { name: pickerLabel }).getAttribute('aria-describedby'),
      'subtitle-selected-file subtitle-file-feedback',
    );
    assert.equal(
      await page.getByRole('button', { name: '영어 SRT 생성' }).isDisabled(),
      false,
    );
    assert.equal(await page.getByText('dropped-video.webm', { exact: true }).count(), 1);

    await page.getByRole('button', { name: '지우기' }).click();
    assert.equal(await page.getByText('dropped-video.webm', { exact: true }).count(), 0);
    assert.equal(
      await picker.evaluate((element) => document.activeElement === element),
      true,
    );
    assert.equal(await page.locator('.field.has-error').count(), 0);
    assert.equal(
      await picker.getAttribute('aria-describedby'),
      'subtitle-file-feedback',
    );

    await chooseSubtitleFileThroughPicker(page, picker, 'click', {
      buffer: Buffer.from('too-large-video'),
      mimeType: 'video/mp4',
      name: 'size-error.mp4',
    });
    await page.getByText('size-error.mp4', { exact: true }).waitFor();
    await page.getByRole('button', { name: '영어 SRT 생성' }).click();
    await page
      .locator('#subtitle-file-feedback')
      .getByText(/파일이 너무 큽니다\./, { exact: false })
      .waitFor();
    assert.equal(
      await page.getByRole('heading', { name: '자막 추출' }).count(),
      1,
    );
    assert.equal(await page.locator('.field.has-error').count(), 1);
    assert.equal(
      await page.getByRole('button', { name: '영어 SRT 생성' }).isDisabled(),
      false,
    );
    await page.getByRole('button', { name: '지우기' }).click();
    assert.equal(
      await picker.evaluate((element) => document.activeElement === element),
      true,
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 자막 파일 drag 위치 안내와 상태 복원을 실제 화면에서 검증한다. */
async function verifySubtitleDragFeedback() {
  /** 위치 안내와 테마 대비를 확인할 좁은 화면 폭. */
  for (const width of [320, 390]) {
    /** 위치 안내 색상을 비교할 theme preference. */
    for (const theme of ['light', 'dark']) {
      /** drag feedback를 확인할 독립 browser context. */
      const context = await createContext({
        viewport: { height: 844, width },
      });
      /** 자막 drag feedback 검증 page. */
      const { page, assertNoRuntimeErrors } = await createPage(context);

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem('mytube-extract-theme-preference', preference);
        }, theme);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          return fulfillJson(route, {}, 404);
        });

        await page.goto(`${staticServer.origin}/subtitles`);
        await page.getByRole('heading', { name: '자막 추출' }).waitFor();
        /** 파일 drag feedback를 표시할 button. */
        const picker = page.getByRole('button', {
          name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
        });
        /** 현재 theme에서 기대하는 위치 안내 semantic token. */
        const expectedTheme = theme === 'dark'
          ? {
              danger: 'rgb(255, 138, 128)',
              processing: 'rgb(169, 180, 242)',
              surface: 'rgb(32, 33, 36)',
              surfaceAlt: 'rgb(41, 42, 45)',
            }
          : {
              danger: 'rgb(198, 40, 40)',
              processing: 'rgb(75, 92, 206)',
              surface: 'rgb(248, 248, 248)',
              surfaceAlt: 'rgb(239, 239, 239)',
            };
        /** drag 이전 dropzone의 실제 표시와 배치. */
        const initialMetrics = await readSubtitleDropzoneMetrics(page);

        assert.equal(initialMetrics.backgroundColor, expectedTheme.surfaceAlt);
        assert.equal(
          initialMetrics.borderColor,
          theme === 'dark' ? 'rgb(133, 133, 133)' : 'rgb(133, 133, 133)',
        );
        assert.equal(initialMetrics.primaryCopy, '영상 선택 또는 드래그');

        // 파일이 아닌 텍스트 drag는 파일 위치 안내를 열지 않는다.
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
          text: 'https://example.test/video',
        });
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 0);
        assert.equal(await page.getByText('영상 선택 또는 드래그', { exact: true }).count(), 1);

        /** 파일 목록을 읽지 않아도 항목 종류만 전달하는 drag 입력. */
        const fileDrag = {
          itemTypes: ['application/octet-stream'],
        };
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', fileDrag);
        await dispatchSubtitleDragEvent(page, picker, 'dragover', fileDrag);
        await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).waitFor();
        /** 파일 진입 중 dropzone의 실제 표시와 배치. */
        const activeMetrics = await readSubtitleDropzoneMetrics(page);

        assert.equal(activeMetrics.backgroundColor, expectedTheme.surface);
        assert.equal(activeMetrics.borderColor, expectedTheme.processing);
        assert.equal(activeMetrics.primaryCopy, '여기에 놓아 영상을 선택하세요');
        assert.equal(await page.getByText('mp4, mov, webm', { exact: true }).count(), 1);
        assert.deepEqual(
          activeMetrics.box,
          initialMetrics.box,
          '파일 진입 안내가 dropzone 크기와 주변 배치를 바꾸지 않아야 한다',
        );

        // 첫 파일이 지원 형식이면 뒤의 비지원 파일 때문에 사전 거부하지 않는다.
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
          itemTypes: ['video/mp4', 'image/png'],
        });
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 1);
        assert.equal(await page.getByText('지원하지 않는 파일 형식입니다', { exact: true }).count(), 0);

        // 명확한 비지원 MIME은 오류색·금지 아이콘·오류 문구로 표시한다.
        for (const mimeType of ['image/png', 'text/plain']) {
          await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
            itemTypes: [mimeType],
          });
          await page.getByText('지원하지 않는 파일 형식입니다', { exact: true }).waitFor();
          /** 명확한 비지원 MIME drag의 실제 표시. */
          const unsupportedMetrics = await readSubtitleDropzoneMetrics(page);

          assert.equal(unsupportedMetrics.backgroundColor, expectedTheme.surface);
          assert.equal(unsupportedMetrics.borderColor, expectedTheme.danger);
          assert.equal(unsupportedMetrics.iconColor, expectedTheme.danger);
          assert.equal(unsupportedMetrics.primaryCopyColor, expectedTheme.danger);
          assert.equal(unsupportedMetrics.primaryCopy, '지원하지 않는 파일 형식입니다');
          assert.deepEqual(unsupportedMetrics.box, initialMetrics.box);
          assert.equal(
            (await picker.getAttribute('aria-describedby'))
              ?.split(/\s+/)
              .includes('subtitle-drag-unsupported-feedback'),
            true,
          );
          assert.equal(await page.getByText('영상 파일을 선택해 주세요.', { exact: true }).count(), 1);

          await dispatchSubtitleDragEvent(page, picker, 'dragleave', {
            itemTypes: [mimeType],
            relatedTarget: 'outside',
          });
          assert.equal(await page.getByText('지원하지 않는 파일 형식입니다', { exact: true }).count(), 0);
          assert.equal(await page.getByText('영상 선택 또는 드래그', { exact: true }).count(), 1);
        }

        // 아이콘에서 문구로 이동하는 내부 dragleave는 실제 영역 이탈이 아니다.
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', fileDrag);
        await dispatchSubtitleDragEvent(page, picker, 'dragleave', {
          ...fileDrag,
          relatedTarget: 'icon',
          target: 'primary',
        });
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 1);

        // dropzone 바깥으로 나가면 일반 안내로 복원한다.
        await dispatchSubtitleDragEvent(page, picker, 'dragleave', {
          ...fileDrag,
          relatedTarget: 'outside',
        });
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 0);
        assert.equal(await page.getByText('영상 선택 또는 드래그', { exact: true }).count(), 1);
        assert.deepEqual(await readSubtitleDropzoneMetrics(page), initialMetrics);

        // 취소된 dragend도 위치 안내를 남기지 않는다.
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', fileDrag);
        await dispatchSubtitleDragEvent(page, picker, 'dragend', fileDrag);
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 0);

        // 실제 놓기 직후에는 선택 경로를 유지하면서 위치 안내를 해제한다.
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', fileDrag);
        await dispatchSubtitleFileDrop(page, picker, {
          mimeType: 'video/mp4',
          name: 'dropped-after-feedback.mp4',
        });
        await page.getByText('dropped-after-feedback.mp4', { exact: true }).waitFor();
        assert.equal(await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).count(), 0);
        assert.equal(await page.getByText('파일 변경', { exact: true }).count(), 1);

        // 기존 오류는 drag 위치 안내 중에도 보존하고, 이탈 뒤 오류 표시로 복원한다.
        await dispatchSubtitleFileDrop(page, picker, {
          mimeType: 'text/plain',
          name: 'rejected-after-feedback.txt',
        });
        await page.getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true }).waitFor();
        await dispatchSubtitleDragEvent(page, picker, 'dragenter', fileDrag);
        const activeErrorMetrics = await readSubtitleDropzoneMetrics(page);
        assert.equal(activeErrorMetrics.primaryCopy, '여기에 놓아 영상을 선택하세요');
        assert.equal(activeErrorMetrics.borderColor, expectedTheme.processing);
        assert.equal(
          await page.getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true }).count(),
          1,
        );

        await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
          itemTypes: ['image/png'],
        });
        const activeUnsupportedErrorMetrics = await readSubtitleDropzoneMetrics(page);
        assert.equal(activeUnsupportedErrorMetrics.primaryCopy, '지원하지 않는 파일 형식입니다');
        assert.equal(activeUnsupportedErrorMetrics.borderColor, expectedTheme.danger);
        assert.equal(activeUnsupportedErrorMetrics.iconColor, expectedTheme.danger);
        assert.equal(
          await page.getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true }).count(),
          1,
        );
        await dispatchSubtitleDragEvent(page, picker, 'dragleave', {
          itemTypes: ['image/png'],
          relatedTarget: 'outside',
        });
        const restoredErrorMetrics = await readSubtitleDropzoneMetrics(page);
        assert.equal(restoredErrorMetrics.primaryCopy, '파일 변경');
        assert.equal(restoredErrorMetrics.borderColor, expectedTheme.danger);
        assert.equal(
          await page.getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true }).count(),
          1,
        );
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 정상 영상이 있는 상태에서 잘못된 drop이 선택·처리 방식·실제 요청 대상을 보존하는지 검증한다. */
async function verifyInvalidSubtitleDropPreservesSelection() {
  /** 잘못된 drop 보존 흐름을 확인할 독립 browser context. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** 잘못된 drop 뒤 제출 가능 상태와 요청 body를 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 자막 업로드 session 생성 요청에서 확인할 원본 정보. */
  const uploadRequests = [];

  try {
    await page.route('https://upload.example/**', async (route) => {
      await route.fulfill({
        body: '',
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'ETag',
          ETag: '"preserved-file-part"',
        },
        status: 200,
      });
    });
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/subtitles/uploads' && request.method() === 'POST') {
        uploadRequests.push(request.postDataJSON());
        return fulfillJson(route, {
          expiresAt: '2026-08-13T12:00:00.000Z',
          objectKey: 'source/preserved-video.mp4',
          partSizeBytes: 1024,
          parts: [{ partNumber: 1, uploadUrl: 'https://upload.example/preserved-file-part' }],
          uploadId: 'preserved-upload-1',
          uploadToken: 'preserved-upload-token',
        });
      }
      if (url.pathname === '/subtitles/uploads/complete') {
        return fulfillJson(
          route,
          subtitleJob(SUBTITLE_ID, 'completed', {
            fileName: 'preserved-video.mp4',
          }),
        );
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(
          route,
          subtitleJob(SUBTITLE_ID, 'completed', {
            fileName: 'preserved-video.mp4',
          }),
        );
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    /** 현재 선택을 조작할 자막 file picker. */
    const picker = page.getByRole('button', {
      name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
    });
    await picker.waitFor();
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'video/mp4',
      name: 'preserved-video.mp4',
    });
    await page.getByText('preserved-video.mp4', { exact: true }).waitFor();

    /** 기존 선택에서 유지해야 하는 처리 방식. */
    const accuracyOption = page.getByRole('radio', { name: /정확도 우선/ });
    await accuracyOption.check();

    // 지원 MIME만으로는 위치 안내를 유지하고, 잘못된 확장자는 실제 drop에서 거부한다.
    await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
      itemTypes: ['video/mp4'],
    });
    await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).waitFor();
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'video/mp4',
      name: 'rejected-extension.txt',
    });
    await page
      .getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();
    assert.equal(await page.getByText('preserved-video.mp4', { exact: true }).count(), 1);

    // 명확한 비지원 사전 표시 뒤에도 실제 drop은 기존 최종 검증과 선택 보존을 따른다.
    await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
      itemTypes: ['text/plain'],
    });
    await page.getByText('지원하지 않는 파일 형식입니다', { exact: true }).waitFor();
    assert.equal(await page.getByText('preserved-video.mp4', { exact: true }).count(), 1);
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'text/plain',
      name: 'rejected-video.txt',
    });
    await page
      .getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();

    assert.equal(await page.getByText('preserved-video.mp4', { exact: true }).count(), 1);
    assert.equal(await page.getByText('rejected-video.txt', { exact: true }).count(), 0);
    assert.equal(
      await page.getByRole('button', { name: '영어 SRT 생성' }).isDisabled(),
      false,
    );
    assert.equal(await accuracyOption.isChecked(), true);

    await page.getByRole('button', { name: '영어 SRT 생성' }).click();
    await page
      .getByRole('heading', { name: '영어 자막 파일이 준비되었습니다' })
      .waitFor();
    await waitForCondition(async () => uploadRequests.length === 1);
    assert.equal(uploadRequests[0].fileName, 'preserved-video.mp4');
    assert.equal(uploadRequests[0].contentType, 'video/mp4');
    assert.equal(uploadRequests[0].whisperModel, 'small_en');
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 선택이 없거나 파일이 아닌 drop에서도 오류·첫 파일 정책·정상 복구를 검증한다. */
async function verifyInvalidSubtitleDropWithoutSelection() {
  /** 선택 보존 경계를 확인할 독립 browser context. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** 빈 선택과 재선택 경로를 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/subtitles`);
    /** 선택·오류 상태를 확인할 자막 file picker. */
    const picker = page.getByRole('button', {
      name: /^(영상 선택 또는 드래그|파일 변경) \(로컬 영상 파일\)$/,
    });
    /** 현재 선택이 없을 때 비활성화되어야 하는 제출 button. */
    const submit = page.getByRole('button', { name: '영어 SRT 생성' });
    await picker.waitFor();
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'video/mp4',
      name: 'kept-video.mp4',
    });
    await page.getByText('kept-video.mp4', { exact: true }).waitFor();

    await dispatchSubtitleDataTransferDrop(page, picker, {
      text: 'https://example.test/video',
    });
    assert.equal(await page.getByText('kept-video.mp4', { exact: true }).count(), 1);

    await dispatchSubtitleDataTransferDrop(page, picker, {
      files: [
        { mimeType: 'video/mp4', name: 'first-rejected.txt' },
        { mimeType: 'video/mp4', name: 'second-valid.mp4' },
      ],
    });
    await page
      .getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();
    assert.equal(await page.getByText('kept-video.mp4', { exact: true }).count(), 1);
    assert.equal(await page.getByText('second-valid.mp4', { exact: true }).count(), 0);
    assert.equal(await submit.isDisabled(), false);

    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: '',
      name: 'empty-mime.mp4',
    });
    await page
      .getByText(PRESERVED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();
    assert.equal(await page.getByText('kept-video.mp4', { exact: true }).count(), 1);

    await page.getByRole('button', { name: '지우기' }).click();
    assert.equal(await page.locator('.selected-file-row').count(), 0);
    assert.equal(await submit.isDisabled(), true);

    // 불명확한 사전 정보는 위치 안내로 두고, 빈 MIME은 실제 drop에서 기존 기준으로 거부한다.
    await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
      itemTypes: ['application/octet-stream'],
    });
    await page.getByText('여기에 놓아 영상을 선택하세요', { exact: true }).waitFor();
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: '',
      name: 'empty-mime.mp4',
    });
    await page
      .getByText(REJECTED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();

    // 선택이 없는 상태의 비지원 사전 표시도 최종 drop 뒤 빈 상태를 유지한다.
    await dispatchSubtitleDragEvent(page, picker, 'dragenter', {
      itemTypes: ['image/png'],
    });
    await page.getByText('지원하지 않는 파일 형식입니다', { exact: true }).waitFor();
    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'text/plain',
      name: 'rejected-without-selection.txt',
    });
    await page
      .getByText(REJECTED_SUBTITLE_DROP_MESSAGE, { exact: true })
      .waitFor();
    assert.equal(await page.locator('.selected-file-row').count(), 0);
    assert.equal(await page.getByText('rejected-without-selection.txt', { exact: true }).count(), 0);
    assert.equal(await submit.isDisabled(), true);

    await dispatchSubtitleFileDrop(page, picker, {
      mimeType: 'video/webm',
      name: 'replacement-video.webm',
    });
    await page.getByText('replacement-video.webm', { exact: true }).waitFor();
    assert.equal(
      await page.getByText(REJECTED_SUBTITLE_DROP_MESSAGE, { exact: true }).count(),
      0,
    );
    assert.equal(await submit.isDisabled(), false);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** native file picker를 열고 파일 선택 결과를 전달한다. */
async function chooseSubtitleFileThroughPicker(page, picker, trigger, file) {
  /** native file picker 이벤트 대기. */
  const fileChooserPromise = page.waitForEvent('filechooser');

  // 클릭은 pointer activation으로, Enter와 Space는 keyboard activation으로 picker를 연다.
  if (trigger === 'click') {
    await picker.click();
  } else {
    await picker.focus();
    await page.keyboard.press(trigger);
  }

  /** 열린 native file picker. */
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(file);
}

/** 브라우저 DataTransfer로 자막 파일 drop을 발생시킨다. */
async function dispatchSubtitleFileDrop(page, picker, file) {
  await dispatchSubtitleDataTransferDrop(page, picker, { files: [file] });
}

/** 자막 dropzone의 표시와 실제 사각형을 직렬화한다. */
async function readSubtitleDropzoneMetrics(page) {
  return page.locator('.subtitle-dropzone').evaluate((element) => {
    /** dropzone computed style. */
    const style = getComputedStyle(element);
    /** dropzone icon. */
    const icon = element.querySelector('svg');
    /** dropzone primary copy. */
    const primaryCopy = element.querySelector('strong');
    /** dropzone layout rectangle. */
    const rect = element.getBoundingClientRect();

    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderTopColor,
      box: {
        height: rect.height,
        left: rect.left,
        top: rect.top,
        width: rect.width,
      },
      iconColor: icon ? getComputedStyle(icon).color : undefined,
      primaryCopy: primaryCopy?.textContent,
      primaryCopyColor: primaryCopy ? getComputedStyle(primaryCopy).color : undefined,
    };
  });
}

/** 브라우저 DataTransfer로 자막 dragenter·dragover·dragleave·dragend를 발생시킨다. */
async function dispatchSubtitleDragEvent(page, picker, type, input = {}) {
  await picker.evaluate(
    (element, dragInput) => {
      /** 브라우저가 전달할 drag data. */
      const dataTransfer = new DataTransfer();
      for (const draggedFile of dragInput.files ?? []) {
        dataTransfer.items.add(
          new File(['subtitle-drag-feedback-test'], draggedFile.name, {
            type: draggedFile.mimeType,
          }),
        );
      }
      if (dragInput.text) {
        dataTransfer.setData('text/plain', dragInput.text);
      }

      /** drag event를 받을 자식 요소 또는 dropzone. */
      const target = dragInput.target === 'primary'
        ? element.querySelector('strong')
        : element;
      /** 내부 이동 여부를 표현할 related target. */
      const relatedTarget = dragInput.relatedTarget === 'icon'
        ? element.querySelector('svg')
        : dragInput.relatedTarget === 'outside'
          ? document.body
          : null;

      /** 파일 목록을 보호한 상태를 재현할 drag data. */
      const protectedDragData = {
        files: [],
        items: (dragInput.itemTypes ?? []).map((type) => ({
          kind: 'file',
          type,
        })),
      };
      /** drag 이벤트. */
      const event = dragInput.itemTypes
        ? new Event(dragInput.type, { bubbles: true, cancelable: true })
        : new DragEvent(dragInput.type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
            relatedTarget,
          });

      if (dragInput.itemTypes) {
        Object.defineProperties(event, {
          dataTransfer: { value: protectedDragData },
          relatedTarget: { value: relatedTarget },
        });
      }

      target?.dispatchEvent(event);
    },
    { ...input, type },
  );
}

/** 브라우저 DataTransfer로 파일·링크·텍스트 drop을 발생시킨다. */
async function dispatchSubtitleDataTransferDrop(page, picker, input = {}) {
  await picker.evaluate(
    (element, dropInput) => {
      /** 브라우저가 전달할 파일 묶음. */
      const dataTransfer = new DataTransfer();
      for (const droppedFile of dropInput.files ?? []) {
        dataTransfer.items.add(
          new File(['subtitle-picker-test'], droppedFile.name, {
            type: droppedFile.mimeType,
          }),
        );
      }
      if (dropInput.text) {
        dataTransfer.setData('text/plain', dropInput.text);
      }
      element.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      );
    },
    input,
  );
}

async function verifyActiveRequestStatusErrors() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context, {
    ignoreHttpErrors: true,
  });

  try {
    await routeApi(page, async ({ request, route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === '/downloads' && request.method() === 'POST') {
        return fulfillJson(route, videoJob(VIDEO_ID, 'queued'));
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, {}, 404);
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/video`);
    await page
      .getByLabel('YouTube URL')
      .fill('https://www.youtube.com/watch?v=abc123_DEF0');
    const submit = page.getByRole('button', { name: '추출 요청' });
    await waitForEnabled(submit);
    await submit.click();

    await page
      .getByText('접수한 작업을 더 이상 찾을 수 없습니다.')
      .waitFor();
    assert.equal(new URL(page.url()).pathname, '/video');
    assert.equal(await receiptCount(page), 1);
    assert.equal(
      await page.getByText('영상 추출 요청이 정상적으로 처리되지 않았습니다.').count(),
      1,
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifyTerminalPolling() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 영상 상태 API 호출 수. */
  let videoStatusCalls = 0;
  /** 자막 상태 API 호출 수. */
  let subtitleStatusCalls = 0;

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
      ['subtitle', SUBTITLE_ID, '2026-08-11T00:01:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        videoStatusCalls += 1;
        const status = videoStatusCalls === 1 ? 'queued' : videoStatusCalls === 2 ? 'processing' : 'completed';
        return fulfillJson(route, videoJob(VIDEO_ID, status));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        subtitleStatusCalls += 1;
        const status = subtitleStatusCalls === 1 ? 'queued' : subtitleStatusCalls === 2 ? 'transcribing' : 'completed';
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, status));
      }
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await page.evaluate(() => {
      /** polling 동안 live region에 표시된 상태 전환 공지. */
      window.__historyStatusAnnouncements = [];
      /** 짧게 교체되는 공지도 놓치지 않고 기록할 observer. */
      const announcementObserver = new MutationObserver(() => {
        /** 현재 live region에 표시된 공지. */
        const message = document
          .querySelector('.history-panel > .history-announcement')
          ?.textContent?.trim();

        if (message) {
          window.__historyStatusAnnouncements.push(message);
        }
      });
      announcementObserver.observe(document.body, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    });
    await waitForCondition(
      async () =>
        (await page.locator('.history-status').getByText('완료', { exact: true }).count()) === 2,
    );
    await waitForCondition(async () => {
      /** 관찰 기간에 기록한 모든 상태 전환 공지. */
      const messages = await page.evaluate(
        () => window.__historyStatusAnnouncements.join(' '),
      );
      return messages.includes('영상 요청') && messages.includes('자막 요청');
    });
    /** terminal 상태에 도달했을 때 종류별 API 호출 수. */
    const terminalCallCounts = {
      subtitle: subtitleStatusCalls,
      video: videoStatusCalls,
    };
    await page.waitForTimeout(3_000);
    assert.deepEqual(
      { subtitle: subtitleStatusCalls, video: videoStatusCalls },
      terminalCallCounts,
    );
    assert.ok(videoStatusCalls >= 3);
    assert.ok(subtitleStatusCalls >= 3);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifyReceiptErrorHandling() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context, {
    ignoreHttpErrors: true,
  });
  let networkCalls = 0;
  let transientCalls = 0;

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
      ['video', VIDEO_OTHER_ID, '2026-08-11T00:01:00.000Z'],
      ['subtitle', SUBTITLE_ID, '2026-08-11T00:02:00.000Z'],
      ['subtitle', SUBTITLE_OTHER_ID, '2026-08-11T00:03:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        transientCalls += 1;
        return fulfillJson(route, {}, 500);
      }
      if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
        return fulfillJson(route, {}, 404);
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'completed'));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) {
        networkCalls += 1;
        return route.abort('failed');
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await page.getByText('더 이상 조회할 수 없는 요청을 내역에서 제거했습니다.').waitFor();
    await waitForCondition(async () => transientCalls > 0);
    await waitForCondition(async () => networkCalls > 0);
    await waitForCondition(async () => (await page.getByText('조회 오류', { exact: true }).count()) === 2);
    assert.equal(await page.getByText('실패', { exact: true }).count(), 0);

    assert.notEqual(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_OTHER_ID)),
      null,
    );
    assert.notEqual(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)),
      null,
    );
    assert.notEqual(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        receiptKey('subtitle', SUBTITLE_OTHER_ID),
      ),
      null,
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 요청 내역 삭제·undo의 삭제, 복원, 연속 삭제, 만료, focus 경로를 검증한다. */
async function verifyHistoryDeleteUndo() {
  /** 삭제·복원 여정을 확인할 독립 browser context. */
  const context = await createContext({ viewport: { height: 844, width: 390 } });
  /** history 삭제·복원 여정을 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 삭제 후 되돌린 요청에서 유지할 서버 제목. */
  const restoredVideoTitle = 'Video title preserved after undo';
  /** 삭제 후에도 남아 있을 다른 영상 요청 제목. */
  const remainingVideoTitle = 'Another video title stays distinct';

  try {
    await seedReceipts(page, [
      ['subtitle', SUBTITLE_ID, '2026-08-11T00:02:00.000Z'],
      ['video', VIDEO_ID, '2026-08-11T00:01:00.000Z'],
      ['video', VIDEO_OTHER_ID, '2026-08-11T00:00:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') {
        return fulfillJson(route, healthResponse());
      }
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_ID, 'completed', { title: restoredVideoTitle }),
        );
      }
      if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_OTHER_ID, 'completed', { title: remainingVideoTitle }),
        );
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'completed'));
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await waitForHistoryCount(page, 3);

    /** 중간 항목을 삭제해 다음 항목의 다운로드 focus를 확인한다. */
    const deleteButtons = page.locator('.history-remove-button');
    await page.locator('.history-details-toggle').nth(1).click();
    await deleteButtons.nth(1).click();
    await waitForHistoryCount(page, 2);
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );
    assert.notEqual(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)),
      null,
    );
    assert.notEqual(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_OTHER_ID)),
      null,
    );
    await page
      .getByRole('button', { name: '삭제한 영상 요청 되돌리기' })
      .waitFor();
    assert.match(await page.locator('.history-undo').textContent(), /되돌릴 수 있습니다/);
    assert.doesNotMatch(await page.locator('.history-undo').textContent(), /초/);
    await waitForCondition(
      async () =>
        await page.locator('.history-actions a').nth(1).evaluate(
          (element) => document.activeElement === element,
        ),
    );
    assert.equal(await page.locator('[role="status"]').count(), 1);
    assert.equal(await page.locator('[role="alert"]').count(), 0);

    /** 삭제한 항목을 undo해 원래 위치와 접수 시각을 복원한다. */
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).click();
    await waitForHistoryCount(page, 3);
    assert.deepEqual(
      await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), receiptKey('video', VIDEO_ID)),
      { acceptedAt: '2026-08-11T00:01:00.000Z' },
    );
    assert.deepEqual(
      await page.locator('.history-item h3').allTextContents(),
      ['sample.mp4', restoredVideoTitle, remainingVideoTitle],
    );
    await waitForCondition(
      async () =>
        await page.locator('.history-item').nth(1).getByRole('heading').evaluate(
          (element) => document.activeElement === element,
        ),
    );
    assert.equal(await page.locator('[role="status"]').count(), 1);
    assert.equal(await page.locator('[role="alert"]').count(), 0);

    /** 마지막 항목 삭제 후에는 이전 항목의 다운로드로 focus를 되돌린다. */
    await page.locator('.history-details-toggle').last().click();
    await page.locator('.history-remove-button').last().click();
    await waitForHistoryCount(page, 2);
    await waitForCondition(
      async () =>
        await page.locator('.history-actions a').last().evaluate(
          (element) => document.activeElement === element,
        ),
    );
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).click();
    await waitForHistoryCount(page, 3);

    /** 첫 삭제를 두 번째 삭제로 교체해 가장 최근 undo만 남는지 확인한다. */
    await page.locator('.history-details-toggle').first().click();
    await page.locator('.history-remove-button').first().click();
    await waitForHistoryCount(page, 2);
    assert.equal(
      await page.getByRole('button', { name: '삭제한 자막 요청 되돌리기' }).count(),
      1,
    );
    await page.locator('.history-details-toggle').first().click();
    await page.locator('.history-remove-button').first().click();
    await waitForHistoryCount(page, 1);
    assert.equal(
      await page.getByRole('button', { name: '삭제한 자막 요청 되돌리기' }).count(),
      0,
    );
    assert.equal(
      await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).count(),
      1,
    );
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)),
      null,
    );
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );

    /** 가장 최근 삭제만 복원하고 이전 삭제는 확정한다. */
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).click();
    await waitForHistoryCount(page, 2);
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('subtitle', SUBTITLE_ID)),
      null,
    );
    assert.deepEqual(
      await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), receiptKey('video', VIDEO_ID)),
      { acceptedAt: '2026-08-11T00:01:00.000Z' },
    );

    /** 시간이 지나도 undo 동작은 남아 있고(시간 제한 없음) 삭제는 유지되는지 확인한다. */
    await page.locator('.history-details-toggle').first().click();
    await page.locator('.history-remove-button').first().click();
    await waitForHistoryCount(page, 1);
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).waitFor();
    await page.waitForTimeout(8_200);
    assert.equal(await page.getByRole('button', { name: /되돌리기/ }).count(), 1);
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );

    /** 마지막 항목 삭제 후에는 목록 제목으로 focus를 옮긴다. */
    await page.locator('.history-details-toggle').first().click();
    await page.locator('.history-remove-button').first().click();
    await waitForHistoryCount(page, 0);
    await waitForCondition(
      async () =>
        await page.locator('#history-title').evaluate(
          (element) => document.activeElement === element,
        ),
    );
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_OTHER_ID)),
      null,
    );
    await page.getByRole('link', { name: '영상 추출', exact: true }).click();
    await page.getByRole('heading', { name: '영상 추출' }).waitFor();
    await page.getByRole('link', { name: '요청 내역', exact: true }).click();
    await page
      .getByRole('heading', { name: '요청 내역' })
      .waitFor();
    await waitForHistoryCount(page, 0);
    assert.equal(await page.getByRole('button', { name: /되돌리기/ }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 삭제 후 undo 안내와 빈 상태가 viewport·하단 navigation을 침범하지 않는지 검증한다. */
async function verifyHistoryDeleteUndoResponsiveLayout() {
  /** 삭제·복원 표면을 확인할 viewport 폭. */
  for (const width of [320, 390, 1280]) {
    /** 삭제·복원 표면을 확인할 테마. */
    for (const theme of ['light', 'dark']) {
      /** 현재 viewport에 맞춘 독립 browser context. */
      const context = await createContext({
        viewport: { height: width <= 820 ? 844 : 900, width },
      });
      /** 현재 theme와 viewport의 history page. */
      const { page, assertNoRuntimeErrors } = await createPage(context);

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem(
            'mytube-extract-theme-preference',
            preference,
          );
        }, theme);
        await seedReceipts(page, [
          ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
        ]);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          if (url.pathname === `/downloads/${VIDEO_ID}`) {
            return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
          }

          return fulfillJson(route, {}, 404);
        });

        await page.goto(`${staticServer.origin}/history`);
        await waitForHistoryCount(page, 1);
        await page.locator('.history-details-toggle').click();
    await page.locator('.history-remove-button').click();
        await waitForHistoryCount(page, 0);
        await page.getByText('시작할 작업을 선택하세요.', { exact: true }).waitFor();
        await page
          .getByRole('button', { name: '삭제한 영상 요청 되돌리기' })
          .waitFor();

        /** 삭제 후 undo·빈 상태의 실제 viewport 영역. */
        const layoutMetrics = await page.evaluate(() => {
          /** 요소의 viewport 사각형을 직렬화한다. */
          const toBox = (element) => {
            const rect = element?.getBoundingClientRect();
            return rect
              ? {
                  bottom: rect.bottom,
                  height: rect.height,
                  left: rect.left,
                  right: rect.right,
                  top: rect.top,
                  width: rect.width,
                }
              : null;
          };
          /** 삭제 직후 표시되는 undo 안내. */
          const undo = document.querySelector('.history-undo');
          /** undo 안내의 실제 조작 button. */
          const undoButton = document.querySelector('.history-undo__button');
          /** 삭제 직후 함께 표시되는 빈 history surface. */
          const emptyState = document.querySelector('.history-empty');

          return {
            document: {
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
            },
            emptyState: toBox(emptyState),
            undo: undo
              ? {
                  box: toBox(undo),
                  clientWidth: undo.clientWidth,
                  scrollWidth: undo.scrollWidth,
                }
              : null,
            undoButton: toBox(undoButton),
          };
        });

        assert.deepEqual(layoutMetrics.document, {
          clientWidth: width,
          scrollWidth: width,
        });
        assert.ok(
          layoutMetrics.undo?.box &&
            layoutMetrics.undo.box.left >= 0 &&
            layoutMetrics.undo.box.right <= width &&
            layoutMetrics.undo.scrollWidth <= layoutMetrics.undo.clientWidth,
        );
        assert.ok(
          layoutMetrics.undoButton &&
            layoutMetrics.undoButton.width >= 44 &&
            layoutMetrics.undoButton.height >= 44 &&
            layoutMetrics.undoButton.left >= 0 &&
            layoutMetrics.undoButton.right <= width,
        );
        assert.ok(layoutMetrics.emptyState);
        await verifyResponsiveNavigationLayout(page, width, '/history');
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 삭제 storage 접근 실패 시 기존 항목과 실패 공지를 유지하는지 검증한다. */
async function verifyHistoryDeleteStorageFailure() {
  /** 삭제 storage 실패를 확인할 독립 browser context. */
  const context = await createContext();
  /** 삭제 storage 실패를 확인할 history page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 삭제 실패 뒤에도 유지되는 서버 제목. */
  const storageFailureTitle = 'Title stays visible when deletion is blocked';

  try {
    await page.addInitScript(({ key, prefix }) => {
      localStorage.setItem(key, JSON.stringify({ acceptedAt: '2026-08-11T00:00:00.000Z' }));

      /** 원래 removeItem 함수. */
      const removeItem = Storage.prototype.removeItem;

      Storage.prototype.removeItem = function blockReceiptRemoval(storageKey) {
        if (storageKey.startsWith(prefix)) {
          throw new DOMException('Receipt storage is disabled.', 'SecurityError');
        }

        return removeItem.call(this, storageKey);
      };
    }, { key: receiptKey('video', VIDEO_ID), prefix: RECEIPT_PREFIX });
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_ID, 'completed', { title: storageFailureTitle }),
        );
      }

      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await waitForHistoryCount(page, 1);
    await page.locator('.history-details-toggle').click();
    await page.locator('.history-remove-button').click();

    /** 삭제 실패를 전달한 alert 문장. */
    const alertMessage = page.getByRole('alert');
    await alertMessage.waitFor();
    const alertText = await alertMessage.textContent();

    assert.match(alertText ?? '', /삭제하지 못했습니다/);
    assert.doesNotMatch(alertText ?? '', /내역에서 삭제했습니다/);
    assert.equal(await page.locator('.history-item').count(), 1);
    assert.equal(await page.getByRole('heading', { name: storageFailureTitle }).count(), 1);
    assert.equal(await page.getByRole('button', { name: /되돌리기/ }).count(), 0);
    assert.notEqual(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );
    assert.equal(await page.getByRole('alert').count(), 1);
    assert.equal(await page.getByRole('status').count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 복원 시 localStorage 접근이 막히면 삭제 상태와 alert를 유지하는지 검증한다. */
async function verifyHistoryUndoStorageFailure() {
  /** 복원 storage 실패를 확인할 독립 browser context. */
  const context = await createContext();
  /** 복원 storage 실패를 확인할 page. */
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await page.addInitScript(({ key, prefix }) => {
      localStorage.setItem(key, JSON.stringify({ acceptedAt: '2026-08-11T00:00:00.000Z' }));

      /** 원래 receipt 저장 함수. */
      const setItem = Storage.prototype.setItem;

      Storage.prototype.setItem = function blockReceiptRestore(storageKey, value) {
        if (storageKey.startsWith(prefix)) {
          throw new DOMException('Receipt storage is disabled.', 'SecurityError');
        }

        return setItem.call(this, storageKey, value);
      };
    }, { key: receiptKey('video', VIDEO_ID), prefix: RECEIPT_PREFIX });
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_ID, 'completed'));
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await waitForHistoryCount(page, 1);
    await page.locator('.history-details-toggle').click();
    await page.locator('.history-remove-button').click();
    await waitForHistoryCount(page, 0);
    await page.getByRole('button', { name: '삭제한 영상 요청 되돌리기' }).click();

    await page.getByRole('alert').waitFor();
    assert.match(
      await page.getByRole('alert').textContent(),
      /복원하지 못했습니다/,
    );
    assert.doesNotMatch(
      await page.getByRole('alert').textContent(),
      /복원했습니다/,
    );
    assert.equal(await page.getByRole('button', { name: /되돌리기/ }).count(), 0);
    assert.equal(await page.locator('.history-item').count(), 0);
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), receiptKey('video', VIDEO_ID)),
      null,
    );
    assert.equal(await page.locator('[role="alert"]').count(), 1);
    assert.equal(await page.locator('[role="status"]').count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifyCrossTabStorage() {
  const context = await createContext();
  const { page: historyPage, assertNoRuntimeErrors } = await createPage(context);
  const { page: writerPage, assertNoRuntimeErrors: assertWriterNoErrors } =
    await createPage(context);
  /** 다른 탭에서 삭제·재추가해도 서버 응답으로 유지할 영상 제목. */
  const crossTabVideoTitle = 'Cross-tab title remains attached to the request';

  try {
    for (const page of [historyPage, writerPage]) {
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === `/downloads/${VIDEO_ID}`) {
          return fulfillJson(
            route,
            videoJob(VIDEO_ID, 'completed', { title: crossTabVideoTitle }),
          );
        }
        if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
          return fulfillJson(route, subtitleJob(SUBTITLE_ID, 'completed'));
        }
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        return fulfillJson(route, {}, 404);
      });
    }

    await writerPage.goto(`${staticServer.origin}/video`);
    await writerPage.evaluate(
      ({ entries, prefix }) => {
        for (const [kind, jobId, acceptedAt] of entries) {
          localStorage.setItem(`${prefix}${kind}:${jobId}`, JSON.stringify({ acceptedAt }));
        }
      },
      {
        entries: [
          ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
          ['subtitle', SUBTITLE_ID, '2026-08-11T00:01:00.000Z'],
        ],
        prefix: RECEIPT_PREFIX,
      },
    );
    await historyPage.goto(
      `${staticServer.origin}/history?kind=video&jobId=${VIDEO_ID}`,
    );
    await waitForHistoryCount(historyPage, 2);
    await historyPage
      .getByRole('heading', { name: crossTabVideoTitle, exact: true })
      .waitFor();

    await writerPage.evaluate((key) => localStorage.removeItem(key), receiptKey('video', VIDEO_ID));
    await waitForHistoryCount(historyPage, 1);
    assert.equal(await historyPage.getByRole('heading', { name: 'sample.mp4' }).count(), 1);

    await writerPage.evaluate(
      ({ key, value }) => localStorage.setItem(key, value),
      {
        key: receiptKey('video', VIDEO_ID),
        value: JSON.stringify({ acceptedAt: '2026-08-11T00:02:00.000Z' }),
      },
    );
    await waitForHistoryCount(historyPage, 2);
    assert.equal(
      await historyPage
        .getByRole('heading', { name: crossTabVideoTitle, exact: true })
        .count(),
      1,
    );
    assertNoRuntimeErrors();
    assertWriterNoErrors();
  } finally {
    await context.close();
  }
}

async function verifyBlockedStorageFallback() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** storage 차단 상태에서도 서버 응답으로 표시할 영상 제목. */
  const blockedStorageTitle = 'Title remains available from the direct link';

  try {
    await page.addInitScript(() => {
      const fail = () => {
        throw new DOMException('Storage is disabled.', 'SecurityError');
      };
      Object.defineProperty(Storage.prototype, 'length', { configurable: true, get: fail });
      Storage.prototype.getItem = fail;
      Storage.prototype.setItem = fail;
      Storage.prototype.removeItem = fail;
    });
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_ID, 'completed', { title: blockedStorageTitle }),
        );
      }
      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history?kind=video&jobId=${VIDEO_ID}`);
    await page.getByText('이 브라우저에 내역을 저장하지 못했습니다.', { exact: false }).waitFor();
    await page.getByRole('heading', { name: blockedStorageTitle }).waitFor();
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

async function verifyRetryRoutes() {
  const context = await createContext();
  const { page, assertNoRuntimeErrors } = await createPage(context);

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:00:00.000Z'],
      ['subtitle', SUBTITLE_OTHER_ID, '2026-08-11T00:01:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(route, videoJob(VIDEO_ID, 'failed'));
      }
      if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) {
        return fulfillJson(route, subtitleJob(SUBTITLE_OTHER_ID, 'expired'));
      }
      return fulfillJson(route, {}, 404);
    });
    await page.goto(`${staticServer.origin}/history`);

    await waitForCondition(async () => (await page.getByRole('button', { name: '다시 요청' }).count()) === 2);
    assert.equal(await page.getByRole('link', { name: '다시 요청' }).count(), 0);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 빈 요청 내역의 시작점·보관 모델·표면 계층을 viewport와 theme별로 검증한다. */
async function verifyEmptyHistoryProductModel() {
  /** 빈 상태를 확인할 모바일·데스크톱 viewport 폭. */
  for (const width of [320, 390, 1280]) {
    /** 빈 내역의 light·dark 표면을 각각 독립적으로 확인한다. */
    for (const theme of ['light', 'dark']) {
      /** 빈 내역의 모바일·데스크톱 viewport. */
      const context = await createContext({
        viewport: { height: width <= 820 ? 844 : 900, width },
      });
      /** 빈 상태 browser page와 runtime error assertion. */
      const { page, assertNoRuntimeErrors } = await createPage(context);

      try {
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          return fulfillJson(route, {}, 404);
        });
        await page.addInitScript((preference) => {
          localStorage.setItem(
            'mytube-extract-theme-preference',
            preference,
          );
        }, theme);
        await page.goto(`${staticServer.origin}/history`);
        await page.getByText('시작할 작업을 선택하세요.', { exact: true }).waitFor();

        assert.equal(await page.getByRole('heading', { name: '요청 내역' }).count(), 1);
        assert.equal(
          await page
            .getByText('이 브라우저에서 접수한 최근 요청을 20건까지 보여 줍니다.', {
              exact: true,
            })
            .count(),
          1,
        );

        /** 빈 상태에서 제공하는 두 개의 요청 시작 링크. */
        const emptyLinks = page.locator('.history-empty__link');
        assert.equal(await emptyLinks.count(), 2);
        // 공통 아이콘 기본 크기가 화면의 28px 크기를 덮지 않아야 한다.
        assert.deepEqual(await emptyLinks.locator('svg').evaluateAll((icons) =>
          icons.map((icon) => {
            /** 화면에 실제 표시된 아이콘 크기. */
            const bounds = icon.getBoundingClientRect();
            return [bounds.width, bounds.height];
          }),
        ), [[28, 28], [28, 28]]);
        assert.deepEqual(
          await emptyLinks.evaluateAll((links) =>
            links.map((link) => link.getAttribute('href')),
          ),
          ['/video', '/subtitles'],
        );
        /** 키보드 focus와 손가락 조작을 위한 링크 크기. */
        for (const link of await emptyLinks.all()) {
          await link.focus();
          assert.equal(
            await link.evaluate((element) => document.activeElement === element),
            true,
          );
        }
        assert.equal(
          await page
            .getByText(
              'YouTube URL로 비디오(MP4) 또는 오디오(MP3)를 받습니다.',
              { exact: true },
            )
            .count(),
          1,
        );
        assert.equal(
          await page
            .getByText('로컬 영상으로 영어 자막 파일(SRT)을 만듭니다.', {
              exact: true,
            })
            .count(),
          1,
        );
        assert.equal(
          await page
            .getByText(
              '요청 내역은 이 브라우저에만 저장되며, 완료 파일은 7일 동안 보관됩니다.',
              { exact: true },
            )
            .count(),
          1,
        );
        assert.equal(await page.locator('.request-flow').count(), 0);
        assert.deepEqual(
          await page.locator('.request-flow__step > span:last-child').allTextContents(),
          [],
        );

        /** 빈 내역 표면과 링크의 실제 viewport 영역. */
        const layoutMetrics = await page.evaluate(() => {
          /** 빈 내역의 flat work surface. */
          const panel = document.querySelector('.history-panel');
          /** 빈 상태 시작 링크 영역. */
          const links = [...document.querySelectorAll('.history-empty__link')];
          /** 요소의 viewport 영역을 직렬화한다. */
          const toBox = (element) => {
            /** 요소의 viewport 사각형. */
            const rect = element?.getBoundingClientRect();
            return rect
              ? {
                  bottom: rect.bottom,
                  height: rect.height,
                  left: rect.left,
                  right: rect.right,
                  top: rect.top,
                  width: rect.width,
                }
              : null;
          };

          return {
            document: {
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
            },
            links: links.map(toBox),
            panel: {
              backgroundColor: panel
                ? getComputedStyle(panel).backgroundColor
                : null,
              borderTopWidth: panel
                ? getComputedStyle(panel).borderTopWidth
                : null,
              boxShadow: panel ? getComputedStyle(panel).boxShadow : null,
            },
          };
        });
        assert.deepEqual(layoutMetrics.document, {
          clientWidth: width,
          scrollWidth: width,
        });
        assert.equal(layoutMetrics.panel.borderTopWidth, '0px');
        assert.equal(layoutMetrics.panel.boxShadow, 'none');
        assert.equal(layoutMetrics.panel.backgroundColor, 'rgba(0, 0, 0, 0)');
        assert.ok(
          layoutMetrics.links.every(
            (link) =>
              link &&
              link.width > 0 &&
              link.height >= 44 &&
              link.left >= 0 &&
              link.right <= width,
          ),
        );

        /** viewport별 빈 상태 링크 열 배치. */
        const linkColumns = await page
          .locator('.history-empty__links')
          .evaluate((element) => getComputedStyle(element).gridTemplateColumns);
        assert.equal(linkColumns.trim().split(/\s+/).length, width <= 560 ? 1 : 2);
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 영상 제목이 있거나 없을 때의 내역 제목·메타데이터·접수증 보존을 검증한다. */
async function verifyHistoryTitles() {
  /** 제목과 원본 링크의 좁은 viewport 동작을 확인할 context. */
  const context = await createContext({
    viewport: { height: 844, width: 390 },
  });
  /** 제목 검증에 사용할 browser page와 runtime 오류 수집기. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 제목이 있는 영상 요청에 사용할 원본 제목. */
  const titledTitle = 'A preserved video title that wraps on a narrow viewport';
  /** 제목이 없을 때 표시할 원본 영상 링크. */
  const untitledSourceUrl = `https://www.youtube.com/watch?v=${VIDEO_OTHER_ID}`;
  /** 제목이 있는 접수증의 저장 시각. */
  const acceptedAt = '2026-08-11T00:03:00.000Z';

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, acceptedAt],
      ['video', VIDEO_OTHER_ID, '2026-08-11T00:02:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_ID, 'completed', {
            quality: '192',
            title: titledTitle,
            type: 'audio',
          }),
        );
      }
      if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
        return fulfillJson(
          route,
          videoJob(VIDEO_OTHER_ID, 'failed', {
            quality: '720',
            sourceUrl: untitledSourceUrl,
            title: null,
            type: 'video',
          }),
        );
      }

      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await page.getByRole('heading', { name: titledTitle, exact: true }).waitFor();
    await page
      .getByRole('heading', { name: untitledSourceUrl, exact: true })
      .waitFor();

    assert.deepEqual(
      await page.locator('.history-item h3').allTextContents(),
      [titledTitle, untitledSourceUrl],
    );
    assert.equal(
      await page
        .getByRole('heading', { name: titledTitle, exact: true })
        .locator('a')
        .count(),
      0,
    );
    /** 제목 없는 항목이 제공하는 원본 영상 링크. */
    const sourceLink = page.getByRole('link', {
      name: untitledSourceUrl,
      exact: true,
    });
    assert.equal(await sourceLink.count(), 1);
    assert.equal(await sourceLink.getAttribute('href'), untitledSourceUrl);
    assert.ok(
      (await page.locator('.history-item__header-detail').allTextContents()).some(
        (text) => text.includes('오디오 · 192 kbps'),
      ),
    );
    assert.ok(
      (await page.locator('.history-item__header-detail').allTextContents()).some(
        (text) => text.includes('비디오 · 720p'),
      ),
    );
    await page.reload();
    await page.getByRole('heading', { name: titledTitle, exact: true }).waitFor();
    await page
      .getByRole('heading', { name: untitledSourceUrl, exact: true })
      .waitFor();
    await page.goto(
      `${staticServer.origin}/history?kind=video&jobId=${VIDEO_OTHER_ID}`,
    );
    await page.locator('.history-item.is-highlighted').waitFor();
    assert.equal(
      await page.getByRole('link', { name: untitledSourceUrl, exact: true }).count(),
      1,
    );
    assert.deepEqual(
      await page.locator('.history-item h3').allTextContents(),
      [titledTitle, untitledSourceUrl],
    );
    assert.deepEqual(
      await page.evaluate(({ jobId, prefix }) => {
        /** 브라우저 접수증에 저장된 원문. */
        const value = localStorage.getItem(`${prefix}video:${jobId}`);
        return value ? JSON.parse(value) : null;
      }, { jobId: VIDEO_ID, prefix: RECEIPT_PREFIX }),
      { acceptedAt },
    );
    /** 각 항목 article과 연결된 제목 ID. */
    const articleTitleIds = await page
      .locator('.history-item article')
      .evaluateAll((articles) =>
        articles.map((article) => {
          /** article이 참조하는 제목 element ID. */
          const titleId = article.getAttribute('aria-labelledby');
          return {
            hasTitle: Boolean(titleId && document.getElementById(titleId)),
            titleId,
          };
        }),
      );
    assert.equal(articleTitleIds.length, 2);
    assert.ok(
      articleTitleIds.every(
        ({ hasTitle, titleId }) => hasTitle && typeof titleId === 'string',
      ),
    );
    assert.deepEqual(
      await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      })),
      { clientWidth: 390, scrollWidth: 390 },
    );
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 처리 중 원본 링크가 제목으로 바뀌고 실패 뒤에도 제목이 남는지 검증한다. */
async function verifyHistoryTitleArrivalDuringProcessing() {
  /** 처리 중 제목 도착을 확인할 독립 browser context. */
  const context = await createContext({
    viewport: { height: 844, width: 390 },
  });
  /** 제목 도착·실패 전환을 확인할 page와 runtime 오류 수집기. */
  const { page, assertNoRuntimeErrors } = await createPage(context);
  /** 처리 중 먼저 표시할 원본 영상 링크. */
  const sourceUrl = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
  /** 다운로드 실패 뒤에도 유지할 확보 제목. */
  const acquiredTitle = 'Title acquired while the file was processing';
  /** 영상 상태 API 호출 횟수. */
  let statusCalls = 0;

  try {
    await seedReceipts(page, [
      ['video', VIDEO_ID, '2026-08-11T00:04:00.000Z'],
    ]);
    await routeApi(page, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        statusCalls += 1;
        return fulfillJson(
          route,
          statusCalls === 1
            ? videoJob(VIDEO_ID, 'processing', {
                sourceUrl,
                title: null,
              })
            : videoJob(VIDEO_ID, 'failed', {
                sourceUrl,
                title: acquiredTitle,
              }),
        );
      }

      return fulfillJson(route, {}, 404);
    });

    await page.goto(`${staticServer.origin}/history`);
    await page.getByRole('heading', { name: sourceUrl, exact: true }).waitFor();
    assert.equal(
      await page.locator('.history-status').getByText('처리 중', { exact: true }).count(),
      1,
    );

    await page.getByRole('heading', { name: acquiredTitle, exact: true }).waitFor();
    assert.equal(
      await page.locator('.history-status').getByText('실패', { exact: true }).count(),
      1,
    );
    assert.equal(await page.getByRole('button', { name: '다시 요청' }).count(), 1);
    assert.ok(statusCalls >= 2);
    assertNoRuntimeErrors();
  } finally {
    await context.close();
  }
}

/** 긴 제목·원본 링크의 reflow, 키보드 실행, 제목 갱신 중 focus·공지 안정성을 검증한다. */
async function verifyHistoryTitleInteractions() {
  /** 공백 없는 긴 한글 제목. */
  const longKoreanTitle = '좁은화면에서도줄바꿈되어조작영역을가리지않는영상제목'.repeat(8);
  /** 공백 없는 긴 영문 제목. */
  const longEnglishTitle = 'UnbrokenEnglishVideoTitleThatMustWrapWithoutOverflow'.repeat(5);
  /** 제목이 없을 때 요청을 구분할 긴 원본 링크. */
  const longSourceUrl = `https://www.youtube.com/watch?v=${LONG_VIDEO_ID}&list=${'x'.repeat(180)}`;

  /** 실제 200% browser zoom에서 390px 화면이 되는 CSS viewport 대표값까지 확인한다. */
  for (const viewport of [
    { height: 844, label: 'narrow', width: 320 },
    { height: 422, label: 'zoomed', width: 195 },
  ]) {
    /** 현재 viewport에서 긴 history 항목을 확인할 독립 context. */
    const context = await createContext({ viewport: { height: viewport.height, width: viewport.width } });
    /** 현재 viewport의 history page와 runtime 오류 수집기. */
    const { page, assertNoRuntimeErrors } = await createPage(context);

    try {
      await seedReceipts(page, [
        ['video', VIDEO_ID, '2026-08-11T00:03:00.000Z'],
        ['video', VIDEO_OTHER_ID, '2026-08-11T00:02:00.000Z'],
        ['video', LONG_VIDEO_ID, '2026-08-11T00:01:00.000Z'],
      ]);
      await routeApi(page, async ({ route, url }) => {
        if (url.pathname === '/health') return fulfillJson(route, healthResponse());
        if (url.pathname === `/downloads/${VIDEO_ID}`) {
          return fulfillJson(
            route,
            videoJob(VIDEO_ID, 'completed', { title: longKoreanTitle }),
          );
        }
        if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
          return fulfillJson(
            route,
            videoJob(VIDEO_OTHER_ID, 'processing', { title: longEnglishTitle }),
          );
        }
        if (url.pathname === `/downloads/${LONG_VIDEO_ID}`) {
          return fulfillJson(
            route,
            videoJob(LONG_VIDEO_ID, 'failed', {
              sourceUrl: longSourceUrl,
              title: null,
            }),
          );
        }

        return fulfillJson(route, {}, 404);
      });

      await page.goto(`${staticServer.origin}/history`);
      await page.getByRole('heading', { name: longKoreanTitle, exact: true }).waitFor();
      await page.getByRole('heading', { name: longEnglishTitle, exact: true }).waitFor();
      await page.getByRole('heading', { name: longSourceUrl, exact: true }).waitFor();

      /** 현재 viewport에서 제목·링크·action의 실제 overflow와 접근 가능한 이름. */
      const layoutMetrics = await page.evaluate(() => {
        /** 실제 조작 요소의 viewport 영역을 직렬화한다. */
        const actions = [...document.querySelectorAll('.history-actions a, .history-actions button')].map((action) => {
          const rect = action.getBoundingClientRect();
          return {
            bottom: rect.bottom,
            height: rect.height,
            left: rect.left,
            right: rect.right,
            width: rect.width,
          };
        });
        /** 각 history article이 참조하는 accessible name element. */
        const headings = [...document.querySelectorAll('.history-item article')].map((article) => {
          const titleId = article.getAttribute('aria-labelledby');
          const title = titleId ? document.getElementById(titleId) : null;
          return {
            hasTitle: Boolean(title),
            titleClientWidth: title?.clientWidth ?? 0,
            titleScrollWidth: title?.scrollWidth ?? 0,
          };
        });

        return {
          articleWidths: [...document.querySelectorAll('.history-item article')].map((article) => ({
            clientWidth: article.clientWidth,
            scrollWidth: article.scrollWidth,
          })),
          document: {
            clientWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
          },
          headings,
          itemWidths: [...document.querySelectorAll('.history-item')].map((item) => ({
            clientWidth: item.clientWidth,
            scrollWidth: item.scrollWidth,
          })),
          actions,
        };
      });

      assert.deepEqual(layoutMetrics.document, {
        clientWidth: viewport.width,
        scrollWidth: viewport.width,
      }, viewport.label);
      assert.ok(
        layoutMetrics.itemWidths.every(({ clientWidth, scrollWidth }) => scrollWidth <= clientWidth),
        `${viewport.label}: history item overflow ${JSON.stringify(layoutMetrics.itemWidths)}`,
      );
      assert.ok(
        layoutMetrics.articleWidths.every(({ clientWidth, scrollWidth }) => scrollWidth <= clientWidth),
        `${viewport.label}: history article overflow ${JSON.stringify(layoutMetrics.articleWidths)}`,
      );
      assert.ok(
        layoutMetrics.headings.every(
          ({ hasTitle, titleClientWidth, titleScrollWidth }) =>
            hasTitle && titleScrollWidth <= titleClientWidth,
        ),
        `${viewport.label}: accessible title overflow`,
      );
      assert.ok(
        layoutMetrics.actions.every(
          (action) =>
            action.width >= 44 &&
            action.height >= 44 &&
            action.left >= 0 &&
            action.right <= viewport.width,
        ),
        `${viewport.label}: action target overflow`,
      );
      assert.equal(await page.getByRole('link', { name: longSourceUrl, exact: true }).count(), 1);
      assertNoRuntimeErrors();
    } finally {
      await context.close();
    }
  }

  /** 제목이 없는 원본 링크가 keyboard Enter로 실제 navigation을 수행하는지 확인할 context. */
  const linkContext = await createContext({ viewport: { height: 844, width: 390 } });
  const { page: linkPage, assertNoRuntimeErrors: assertLinkNoErrors } = await createPage(linkContext);

  try {
    await seedReceipts(linkPage, [['video', LONG_VIDEO_ID, '2026-08-11T00:01:00.000Z']]);
    await routeApi(linkPage, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${LONG_VIDEO_ID}`) {
        return fulfillJson(
          route,
          videoJob(LONG_VIDEO_ID, 'failed', {
            sourceUrl: longSourceUrl,
            title: null,
          }),
        );
      }

      return fulfillJson(route, {}, 404);
    });
    await linkPage.route(longSourceUrl, (route) =>
      route.fulfill({ body: '<title>source</title>', contentType: 'text/html' }),
    );
    await linkPage.goto(`${staticServer.origin}/history`);
    const sourceLink = linkPage.getByRole('link', { name: longSourceUrl, exact: true });
    await sourceLink.focus();
    assert.equal(await sourceLink.evaluate((element) => document.activeElement === element), true);
    await linkPage.keyboard.press('Enter');
    await linkPage.waitForURL(longSourceUrl);
    assert.equal(linkPage.url(), longSourceUrl);
    assertLinkNoErrors();
  } finally {
    await linkContext.close();
  }

  /** 제목이 같은 상태에서 갱신되어도 unrelated focus와 announcement를 유지하는 context. */
  const updateContext = await createContext({ viewport: { height: 844, width: 390 } });
  const { page: updatePage, assertNoRuntimeErrors: assertUpdateNoErrors } = await createPage(updateContext);
  /** 제목 갱신 중 상태 API 호출 횟수. */
  let updateStatusCalls = 0;
  /** 처리 중 원본 링크에서 교체될 서버 제목. */
  const acquiredTitle = 'Acquired title without a status transition';

  try {
    await seedReceipts(updatePage, [['video', VIDEO_ID, '2026-08-11T00:04:00.000Z']]);
    await routeApi(updatePage, async ({ route, url }) => {
      if (url.pathname === '/health') return fulfillJson(route, healthResponse());
      if (url.pathname === `/downloads/${VIDEO_ID}`) {
        updateStatusCalls += 1;
        return fulfillJson(
          route,
          videoJob(VIDEO_ID, 'processing', {
            sourceUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
            title: updateStatusCalls === 1 ? null : acquiredTitle,
          }),
        );
      }

      return fulfillJson(route, {}, 404);
    });
    await updatePage.goto(`${staticServer.origin}/history`);
    await updatePage.getByRole('heading', { name: `https://www.youtube.com/watch?v=${VIDEO_ID}`, exact: true }).waitFor();
    await updatePage.locator('.history-details-toggle').click();
    const deleteButton = updatePage.locator('.history-remove-button');
    await deleteButton.focus();
    await updatePage.getByRole('heading', { name: acquiredTitle, exact: true }).waitFor();
    assert.equal(await deleteButton.evaluate((element) => document.activeElement === element), true);
    assert.equal(await updatePage.locator('.history-announcement').textContent(), '');
    assert.ok(updateStatusCalls >= 2);
    assertUpdateNoErrors();
  } finally {
    await updateContext.close();
  }
}

/** 실제 receipt 목록도 긴 파일명·상태 안내에서 좁은 viewport를 밀어내지 않는지 확인한다. */
async function verifyPopulatedHistoryResponsiveLayout() {
  /** 기존 목록의 실제 데이터 경계를 확인할 viewport 폭. */
  for (const width of [320, 390, 1280]) {
    /** populated history의 light·dark surface를 각각 확인한다. */
    for (const theme of ['light', 'dark']) {
      const context = await createContext({
        viewport: { height: width <= 820 ? 844 : 900, width },
      });
      const { page, assertNoRuntimeErrors } = await createPage(context);
      /** 확대에서도 잘리지 않아야 하는 원본 제목과 주소. */
      const longTitle = '긴영상제목'.repeat(20);
      const longSource = `https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=${'x'.repeat(120)}`;
      const longFileName = `${'long-file-name-'.repeat(12)}.mp4`;
      const longStatusMessage = `${'긴 상태 안내 문구 '.repeat(12)}확인해 주세요.`;

      try {
        await page.addInitScript((preference) => {
          localStorage.setItem(
            'mytube-extract-theme-preference',
            preference,
          );
        }, theme);
        await seedReceipts(page, [
          ['video', VIDEO_ID, '2026-08-11T00:03:00.000Z'],
          ['subtitle', SUBTITLE_ID, '2026-08-11T00:02:00.000Z'],
          ['video', VIDEO_OTHER_ID, '2026-08-11T00:01:00.000Z'],
          ['subtitle', SUBTITLE_OTHER_ID, '2026-08-11T00:00:00.000Z'],
        ]);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          if (url.pathname === `/downloads/${VIDEO_ID}`) {
            return fulfillJson(route, videoJob(VIDEO_ID, 'processing', { title: longTitle }));
          }
          if (url.pathname === `/subtitles/jobs/${SUBTITLE_ID}`) {
            return fulfillJson(route, {
              ...subtitleJob(SUBTITLE_ID, 'completed'),
              fileName: longFileName,
            });
          }
          if (url.pathname === `/downloads/${VIDEO_OTHER_ID}`) {
            return fulfillJson(route, videoJob(VIDEO_OTHER_ID, 'failed', { title: null, sourceUrl: longSource }));
          }
          if (url.pathname === `/subtitles/jobs/${SUBTITLE_OTHER_ID}`) {
            return fulfillJson(
              route,
              subtitleJob(SUBTITLE_OTHER_ID, 'expired', {
                message: longStatusMessage,
              }),
            );
          }

          return fulfillJson(route, {}, 404);
        });
        await page.goto(`${staticServer.origin}/history`);
        const detail = page.locator('.history-item__header h3');
        await detail.first().waitFor();
        await waitForCondition(
          async () =>
            (await detail.allTextContents()).some((text) =>
              text.includes(longFileName),
            ),
        );
        await page.getByText(longStatusMessage, { exact: true }).waitFor();
        assert.equal(await page.locator('.history-item').count(), 4);
        assert.deepEqual(
          await page.locator('.history-item h3').allTextContents(),
          [longTitle, longFileName, longSource, 'sample.mp4'],
        );
        assert.deepEqual(
          await page.locator('.history-status').allTextContents(),
          ['처리 중', '완료', '실패', '만료'],
        );
        assert.deepEqual(
          await page.locator('.history-progress span').allTextContents(),
          ['50%'],
        );
        assert.equal(await page.locator('.history-status--processing').count(), 1);
        assert.equal(await page.locator('.history-status--completed').count(), 1);
        assert.equal(await page.locator('.history-status--failed').count(), 1);
        assert.equal(await page.locator('.history-status--expired').count(), 1);
        assert.equal(await page.getByRole('link', { name: '다운로드' }).count(), 1);
        assert.equal(await page.getByRole('button', { name: '다시 요청' }).count(), 2);
        assert.equal(await page.getByRole('link', { name: '다시 요청' }).count(), 0);
        assert.equal(await page.locator('.request-flow').count(), 0);

        const layoutMetrics = await page.evaluate(() => {
          /** 목록과 항목의 실제 viewport 및 scroll 영역. */
          const panel = document.querySelector('.history-panel');
          const item = document.querySelector('.history-item');
          const article = document.querySelector('.history-item article');
          const toBox = (element) => {
            const rect = element?.getBoundingClientRect();
            return rect
              ? { right: rect.right, width: rect.width }
              : null;
          };

          return {
            document: {
              clientWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
            },
            item: item
              ? {
                  box: toBox(item),
                  clientWidth: item.clientWidth,
                  scrollWidth: item.scrollWidth,
                }
              : null,
            panel: panel
              ? {
                  box: toBox(panel),
                  clientWidth: panel.clientWidth,
                  scrollWidth: panel.scrollWidth,
                }
              : null,
            article: article
              ? {
                  clientWidth: article.clientWidth,
                  scrollWidth: article.scrollWidth,
                }
              : null,
            actions: [...document.querySelectorAll('.history-actions a, .history-actions button')].map((action) => {
              const rect = action.getBoundingClientRect();
              return {
                bottom: rect.bottom,
                height: rect.height,
                left: rect.left,
                right: rect.right,
                width: rect.width,
              };
            }),
          };
        });

        assert.deepEqual(layoutMetrics.document, {
          clientWidth: width,
          scrollWidth: width,
        });
        assert.ok(
          layoutMetrics.panel &&
            layoutMetrics.panel.box &&
            layoutMetrics.panel.box.right <= width &&
            layoutMetrics.panel.scrollWidth <= layoutMetrics.panel.clientWidth,
        );
        assert.ok(
          layoutMetrics.item &&
            layoutMetrics.item.box &&
            layoutMetrics.item.box.right <= width &&
            layoutMetrics.item.scrollWidth <= layoutMetrics.item.clientWidth,
        );
        assert.ok(
          layoutMetrics.article &&
            layoutMetrics.article.scrollWidth <= layoutMetrics.article.clientWidth,
        );
        assert.ok(
          layoutMetrics.actions.length > 0 &&
            layoutMetrics.actions.every(
              (action) =>
                action.width >= 44 &&
                action.height >= 44 &&
                action.left >= 0 &&
                action.right <= width,
            ),
        );
        await documentFontsReady(page);
        /** 실제 표면의 텍스트 대비를 확인한다. */
        const contrasts = await page.locator('.history-status, .history-item__header-detail, .history-message, .history-primary-action, .history-details-toggle').evaluateAll((elements) => {
          /** 브라우저 계산 RGB를 상대 휘도로 변환한다. */
          const luminance = (color) => {
            const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((value) => {
              const channel = value / 255;
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
          };
          return elements.filter((element) => element.checkVisibility()).map((element) => {
            let surface = element;
            while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') surface = surface.parentElement;
            const foreground = luminance(getComputedStyle(element).color);
            const background = luminance(getComputedStyle(surface).backgroundColor);
            return { text: element.textContent, ratio: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) };
          });
        });
        assert.ok(contrasts.every(({ ratio }) => ratio >= 4.5), JSON.stringify(contrasts));
        if (process.env.WEB_SMOKE_SCREENSHOTS) {
          await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/history-${width}-${theme}.png`, fullPage: true });
        }
        // 펼친 상세와 긴 내용도 실제 글자 크기를 두 배로 올려 확인한다.
        for (const toggle of await page.locator('.history-details-toggle').all()) await toggle.click();
        await page.evaluate(() => {
          /** 자식에 같은 배율을 중복 적용하지 않도록 확대 전 크기를 수집한다. */
          const sizes = [...document.querySelectorAll('body *')]
            .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
            .map((element) => [element, parseFloat(getComputedStyle(element).fontSize)]);
          for (const [element, size] of sizes) element.style.fontSize = `${size * 2}px`;
        });
        /** 확대 뒤에도 상세·삭제·주 행동은 44px 이상이며 수평으로 가려지지 않는다. */
        const controls = page.locator('.history-details-toggle, .history-remove-button, .history-actions a, .history-actions button');
        for (const control of await controls.all()) {
          await control.focus();
          assert.equal(await control.evaluate((element) => document.activeElement === element), true);
          const box = await control.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
        }
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        /** 마지막 삭제 조작과 고정 탭 사이의 실제 여유. */
        const enlarged = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          itemsOverflow: [...document.querySelectorAll('.history-item')].some((item) => item.scrollWidth > item.clientWidth),
          lastActionBottom: [...document.querySelectorAll('.history-remove-button')].at(-1).getBoundingClientRect().bottom,
          tabTop: document.querySelector('.bottom-tab-bar').getBoundingClientRect().top,
        }));
        assert.equal(enlarged.overflow, false);
        assert.equal(enlarged.itemsOverflow, false);
        if (width <= 820) assert.ok(enlarged.lastActionBottom <= enlarged.tabTop, JSON.stringify(enlarged));
        if (process.env.WEB_SMOKE_SCREENSHOTS) {
          await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/history-expanded-200-${width}-${theme}.png`, fullPage: true });
        }
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

async function verifyResponsivePrimaryNavigation() {
  // 설정·내비게이션의 모바일 계약은 320x844·390x844, 데스크톱은 1280x900으로 확인한다.
  for (const width of [320, 390, 560, 561, 640, 800, 820, 821, 1280]) {
    for (const theme of ['light', 'dark']) {
      /** 화면 표시·하단 내비게이션의 요구 viewport 높이. */
      const height = width <= 820 ? 844 : 900;
      const context = await createContext({ viewport: { height, width } });
      const { page, assertNoRuntimeErrors } = await createPage(context);

      try {
        await page.addInitScript(
          (preference) => {
            if (!localStorage.getItem('mytube-extract-theme-preference')) {
              localStorage.setItem(
                'mytube-extract-theme-preference',
                preference,
              );
            }
          },
          theme,
        );
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') {
            return fulfillJson(route, healthResponse());
          }

          return fulfillJson(route, {}, 404);
        });
        for (const routePath of RESPONSIVE_NAVIGATION_ROUTES) {
          await page.goto(staticServer.origin + routePath);
          await page.locator('nav[aria-label="주요 메뉴"]:visible').waitFor();
          if (routePath === '/settings') {
            await page.getByRole('heading', { name: '설정' }).waitFor();
            await verifyThemePreference(page, theme);
            await verifySettingsSurface(page, width);
          }
          await verifyResponsiveNavigationLayout(page, width, routePath);
        }
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 설정 화면에서 테마 변경과 reload 복원을 검증한다. */
/** 공통 탐색은 200% 글자 확대에서도 현재 목적지와 본문 끝 조작을 가리지 않는다. */
async function verifyCommonLayoutTextResize() {
  for (const width of [320, 390, 820, 821, 1280]) {
    for (const theme of ['light', 'dark']) {
      /** 시스템 설정과 무관하게 두 팔레트를 각각 검증한다. */
      const context = await createContext({ viewport: { width, height: 900 } });
      /** 기존 API fixture를 사용하는 실제 Web 화면. */
      const { page, assertNoRuntimeErrors } = await createPage(context);
      try {
        await page.addInitScript((preference) => {
          localStorage.setItem('mytube-extract-theme-preference', preference);
        }, theme);
        await routeApi(page, async ({ route, url }) => {
          if (url.pathname === '/health') return fulfillJson(route, healthResponse());
          return fulfillJson(route, {}, 404);
        });
        for (const routePath of RESPONSIVE_NAVIGATION_ROUTES) {
          await page.goto(staticServer.origin + routePath);
          await page.locator('.phase-panel h2').waitFor();
          await documentFontsReady(page);
          if (process.env.WEB_SMOKE_SCREENSHOTS) {
            await page.screenshot({ path: `${process.env.WEB_SMOKE_SCREENSHOTS}/${theme}-${width}-${routePath.slice(1)}.png`, fullPage: true });
          }
          /** 브랜드는 항상 빨강이며 행동색만 테마에 맞춰 무채색으로 반전한다. */
          const palette = await page.evaluate(() => ({
            brand: getComputedStyle(document.querySelector('.app-mark rect')).fill,
            glyph: getComputedStyle(document.querySelector('.app-mark g')).stroke,
            action: getComputedStyle(document.documentElement).getPropertyValue('--color-action-primary').trim(),
          }));
          assert.deepEqual(palette, {
            brand: 'rgb(230, 0, 18)', glyph: 'rgb(255, 255, 255)',
            action: theme === 'dark' ? '#f2f0ee' : '#484848',
          });
          if (routePath === '/subtitles') {
            await page.locator('input[type="file"]').setInputFiles({
              buffer: Buffer.from('video'), mimeType: 'video/mp4',
              name: '매우긴영상파일명'.repeat(18) + '.mp4',
            });
          }
          // 각 요소의 원래 계산값을 먼저 읽어 부모와 자식의 중복 확대를 피한다.
          await page.evaluate(() => {
            /** 실제 글자를 가진 요소별 확대 전 글자 크기. */
            const sizes = [...document.querySelectorAll('body *')]
              .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
              .map((element) => [element, parseFloat(getComputedStyle(element).fontSize)]);
            for (const [element, size] of sizes) element.style.fontSize = `${size * 2}px`;
          });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          /** 화면에 노출된 한 벌의 navigation과 늘어난 탭 크기. */
          const navigation = page.getByRole('navigation', { name: '주요 메뉴' });
          assert.equal(await navigation.count(), 1);
          for (const link of await navigation.getByRole('link').all()) {
            assert.equal(await link.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
            await link.focus();
            assert.equal(await link.evaluate((element) => element === document.activeElement), true);
          }
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          /** 스크롤 끝에서 본문이 탭 위에 있고 공통 레이아웃에 수평 넘침이 없다. */
          const metrics = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            workspaceBottom: document.querySelector('.workspace').getBoundingClientRect().bottom,
            tabTop: document.querySelector('.bottom-tab-bar').getBoundingClientRect().top,
            brandOverflow: [...document.querySelectorAll('.brand-lockup')].some((element) => element.getClientRects().length && element.scrollWidth > element.clientWidth),
          }));
          assert.equal(metrics.scrollWidth, metrics.clientWidth, `${width} ${theme} ${routePath}`);
          assert.equal(metrics.brandOverflow, false);
          if (routePath === '/subtitles') {
            /** 긴 파일명과 200% 글자에서도 파일 조작을 가리지 않는다. */
            const clear = page.getByRole('button', { name: '지우기', exact: true });
            await clear.scrollIntoViewIfNeeded();
            const box = await clear.boundingBox();
            assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
            await clear.click();
            assert.equal(await page.locator('input[type="file"]').evaluate((element) => element.files.length), 0);
          }
          if (width <= 820) assert.ok(metrics.workspaceBottom <= metrics.tabTop, JSON.stringify(metrics));
        }
        assertNoRuntimeErrors();
      } finally {
        await context.close();
      }
    }
  }
}

/** 로컬 폰트 로딩 뒤에만 배치와 스크린샷을 측정한다. */
async function documentFontsReady(page) {
  await page.evaluate(() => document.fonts.ready);
}

async function verifyThemePreference(page, theme) {
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    theme,
  );
  const alternateTheme = theme === 'dark' ? 'light' : 'dark';
  const alternateThemeLabel = alternateTheme === 'dark' ? '다크' : '라이트';
  await page.getByText(alternateThemeLabel, { exact: true }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    alternateTheme,
  );
  await page.goto(`${staticServer.origin}/video`);
  await page.getByRole('heading', { name: '영상 추출' }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => ({
      backgroundColor: getComputedStyle(document.body).backgroundColor,
      theme: document.documentElement.dataset.theme,
    })),
    {
      backgroundColor: alternateTheme === 'dark' ? 'rgb(24, 25, 27)' : 'rgb(255, 255, 255)',
      theme: alternateTheme,
    },
  );
  await page.goto(`${staticServer.origin}/settings`);
  await page.getByRole('heading', { name: '설정' }).waitFor();
  await page.reload();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    alternateTheme,
  );

  /** native radio의 실제 focus와 ArrowRight 선택을 검증한다. */
  const systemRadio = page.getByRole('radio', { name: '시스템' });
  const lightRadio = page.getByRole('radio', { name: '라이트' });
  await systemRadio.focus();
  assert.equal(
    await systemRadio.evaluate((element) => document.activeElement === element),
    true,
  );
  await page.keyboard.press('ArrowRight');
  assert.equal(await lightRadio.isChecked(), true);
  assert.deepEqual(
    await lightRadio.evaluate((element) => {
      const surface = element.nextElementSibling;
      const style = surface ? getComputedStyle(surface) : null;
      return {
        active: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outlineStyle: style?.outlineStyle,
        outlineWidth: style?.outlineWidth,
      };
    }),
    {
      active: true,
      focusVisible: true,
      outlineStyle: 'solid',
      outlineWidth: '2px',
    },
  );
  await page.getByText(alternateThemeLabel, { exact: true }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    alternateTheme,
  );

  await page.getByText('시스템', { exact: true }).click();
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem('mytube-extract-theme-preference'),
    ),
    'system',
  );
  assert.ok(
    ['light', 'dark'].includes(
      await page.evaluate(() => document.documentElement.dataset.theme),
    ),
  );
  /** 현재 system 해석과 반대인 운영체제 theme. */
  const changedSystemTheme =
    (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark'
      ? 'light'
      : 'dark';
  await page.emulateMedia({ colorScheme: changedSystemTheme });
  await waitForCondition(
    async () =>
      (await page.evaluate(() => document.documentElement.dataset.theme)) ===
      changedSystemTheme,
  );
  assert.ok(
    await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas, expectedColor) =>
        metas.every(
          (meta) =>
            meta.getAttribute('content') ===
            (expectedColor === 'dark' ? '#18191b' : '#ffffff'),
        ),
      changedSystemTheme),
  );
  await page.reload();
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem('mytube-extract-theme-preference'),
    ),
    'system',
  );
  assert.ok(
    ['light', 'dark'].includes(
      await page.evaluate(() => document.documentElement.dataset.theme),
    ),
  );
}

/** 설정 route가 flat 표면·테마 조작·focus 계약을 지키는지 확인한다. */
async function verifySettingsSurface(page, width) {
  await page.locator('.settings-panel').waitFor();
  /** 설정 route로 이동하기 전에 여는 더보기 summary. */
  const moreSummary = page.locator('.usage-guide summary');
  await moreSummary.focus();
  await page.keyboard.press('Enter');
  /** 설정 route의 실제 조작 대상. */
  const settingsLink = page.getByRole('link', { name: '설정' });
  /** 설정 화면의 테마 선택 label 영역. */
  const themeOptions = page.locator('.theme-toggle__option');
  /** 설정 surface와 radio geometry를 한 번에 읽는다. */
  const layoutMetrics = await page.evaluate(() => {
    /** 설정의 flat work surface. */
    const panel = document.querySelector('.settings-panel');
    /** 설정 surface와 workspace의 viewport 영역. */
    const panelRect = panel?.getBoundingClientRect();
    const workspaceRect = document.querySelector('.workspace')?.getBoundingClientRect();

    return {
      panel: {
        backgroundColor: panel ? getComputedStyle(panel).backgroundColor : null,
        borderTopWidth: panel ? getComputedStyle(panel).borderTopWidth : null,
        boxShadow: panel ? getComputedStyle(panel).boxShadow : null,
        right: panelRect?.right,
        width: panelRect?.width,
      },
      workspace: {
        right: workspaceRect?.right,
        width: workspaceRect?.width,
      },
    };
  });

  assert.deepEqual(
    {
      clientWidth: await page.evaluate(() => document.documentElement.clientWidth),
      scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth),
    },
    { clientWidth: width, scrollWidth: width },
  );
  assert.equal(layoutMetrics.panel.borderTopWidth, '0px');
  assert.equal(layoutMetrics.panel.boxShadow, 'none');
  assert.equal(layoutMetrics.panel.backgroundColor, 'rgba(0, 0, 0, 0)');
  assert.equal(layoutMetrics.panel.width, layoutMetrics.workspace.width);
  assert.equal(layoutMetrics.panel.right, layoutMetrics.workspace.right);
  assert.equal(await page.getByText('화면 표시', { exact: true }).count(), 1);
  assert.equal(
    await page
      .getByText(
        '화면 표시, 마지막으로 고른 형식·품질·처리 방식, 요청 내역을 이 브라우저에 저장합니다. 요청 URL과 파일 정보는 저장하지 않습니다.',
        { exact: true },
      )
      .count(),
    1,
  );
  assert.equal(await themeOptions.count(), 3);
  assert.ok(
    (await themeOptions.evaluateAll((options) =>
      options.map((option) => {
        const rect = option.getBoundingClientRect();
        return {
          bottom: rect.bottom,
          height: rect.height,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          width: rect.width,
        };
      }),
    )).every(
      (option) =>
        option.width >= 44 &&
        option.height >= 44 &&
        option.left >= 0 &&
        option.right <= width,
    ),
  );
  const settingsBox = await settingsLink.boundingBox();
  assert.ok(settingsBox && settingsBox.width >= 44 && settingsBox.height >= 44);
  await page.keyboard.press('Tab');
  assert.equal(
    await settingsLink.evaluate((element) => document.activeElement === element),
    true,
  );
  assert.equal(
    await settingsLink.evaluate((element) => element.matches(':focus-visible')),
    true,
  );
}

/** 주요 navigation surface의 overflow·touch target·position을 검증한다. */
async function verifyResponsiveNavigationLayout(page, width, routePath) {
  const visibleNavigation = page.locator(
    'nav[aria-label="주요 메뉴"]:visible',
  );
  assert.equal(await visibleNavigation.count(), 1);
  assert.equal(await page.getByRole('navigation', { name: '주요 메뉴' }).count(), 1);
  assert.equal(await visibleNavigation.locator('a').count(), 3);
  if (routePath === '/settings') {
    assert.equal(await visibleNavigation.locator('a[aria-current="page"]').count(), 0);
    assert.equal(
      await page.getByRole('link', { name: '설정' }).getAttribute('aria-current'),
      'page',
    );
  } else {
    assert.equal(await visibleNavigation.locator('a[aria-current="page"]').count(), 1);
  }
  /** 현재 목적지 label의 본문 대비와 설정 secondary marker를 측정한다. */
  const activeLabelContrast = await page.evaluate((isSettingsRoute) => {
    /** CSS 색상을 RGB 배열로 바꾼다. */
    const parseColor = (value) => {
      const channels = value.match(/[\d.]+/g)?.map(Number) ?? [];
      return channels.length >= 3 ? channels.slice(0, 3) : null;
    };
    /** 투명 배경이면 상위 surface를 사용한다. */
    const isTransparent = (value) => {
      const channels = value.match(/[\d.]+/g)?.map(Number) ?? [];
      return channels.length >= 4 && channels[3] === 0;
    };
    /** sRGB channel의 상대 휘도 입력값을 만든다. */
    const linearize = (channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
    };
    /** 두 RGB 색상의 WCAG 대비를 계산한다. */
    const contrastRatio = (foreground, background) => {
      if (!foreground || !background) return 0;
      const foregroundLuminance =
        0.2126 * linearize(foreground[0]) +
        0.7152 * linearize(foreground[1]) +
        0.0722 * linearize(foreground[2]);
      const backgroundLuminance =
        0.2126 * linearize(background[0]) +
        0.7152 * linearize(background[1]) +
        0.0722 * linearize(background[2]);
      const lighter = Math.max(foregroundLuminance, backgroundLuminance);
      const darker = Math.min(foregroundLuminance, backgroundLuminance);
      return (lighter + 0.05) / (darker + 0.05);
    };
    /** route의 현재 목적지 link. */
    const link = isSettingsRoute
      ? document.querySelector('.settings-link[aria-current="page"]')
      : [...document.querySelectorAll('nav[aria-label="주요 메뉴"] a[aria-current="page"]')].find((element) => element.getClientRects().length > 0);
    if (!link) return null;
    const linkStyle = getComputedStyle(link);
    const rootStyle = getComputedStyle(document.documentElement);
    const bodyStyle = getComputedStyle(document.body);
    const background = isTransparent(linkStyle.backgroundColor)
      ? parseColor(bodyStyle.backgroundColor)
      : parseColor(linkStyle.backgroundColor);
    const foreground = parseColor(linkStyle.color);
    return {
      background,
      foreground,
      ratio: contrastRatio(foreground, background),
      textColor: rootStyle.color,
      linkColor: linkStyle.color,
      textDecorationLine: linkStyle.textDecorationLine,
    };
  }, routePath === '/settings');
  assert.ok(activeLabelContrast);
  assert.equal(activeLabelContrast.linkColor, activeLabelContrast.textColor);
  assert.ok(activeLabelContrast.ratio >= 4.5);
  if (routePath === '/settings') {
    assert.match(activeLabelContrast.textDecorationLine, /underline/);
  }
  assert.deepEqual(
    await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    })),
    {
      clientWidth: width,
      scrollWidth: width,
    },
  );

  const navigationMetrics = await visibleNavigation.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const links = [...element.querySelectorAll('a')].map((link) => {
      const linkRect = link.getBoundingClientRect();
      return {
        bottom: linkRect.bottom,
        height: linkRect.height,
        left: linkRect.left,
        right: linkRect.right,
        top: linkRect.top,
        width: linkRect.width,
      };
    });

    return {
      links,
      navigation: {
        bottom: rect.bottom,
        left: rect.left,
        position: getComputedStyle(element).position,
        right: rect.right,
        top: rect.top,
        width: rect.width,
      },
    };
  });
  assert.ok(
    navigationMetrics.links.every(
      (link) =>
        link.height >= 44 &&
        link.width > 0 &&
        link.left >= navigationMetrics.navigation.left &&
        link.right <= navigationMetrics.navigation.right &&
        link.top >= navigationMetrics.navigation.top &&
        link.bottom <= navigationMetrics.navigation.bottom,
    ),
  );

  if (width <= 820) {
    assert.equal(
      await visibleNavigation.evaluate((element) =>
        element.classList.contains('bottom-tab-bar'),
      ),
      true,
    );
    assert.equal(navigationMetrics.navigation.position, 'fixed');
    /** 하단 탭과 본문이 공유해야 하는 콘텐츠 폭과 좌측 위치. */
    const workspaceMetrics = await page.locator('.workspace').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    });
    assert.equal(navigationMetrics.navigation.left, workspaceMetrics.left);
    assert.equal(navigationMetrics.navigation.width, workspaceMetrics.width);
    assert.equal(
      await visibleNavigation.evaluate(() =>
        [...document.styleSheets].some((styleSheet) => {
          try {
            return [...styleSheet.cssRules].some(
              (rule) =>
                rule.selectorText
                  ?.split(',')
                  .some((selector) => selector.trim() === '.bottom-tab-bar') &&
                rule.style.paddingBottom.includes('safe-area-inset-bottom'),
            );
          } catch {
            return false;
          }
        }),
      ),
      true,
    );
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const scrolledMetrics = await page.evaluate(() => {
      const navigation = [...document.querySelectorAll('nav[aria-label="주요 메뉴"]')]
        .find((element) => element.getClientRects().length > 0);
      const workspace = document.querySelector('.workspace');
      const navigationRect = navigation.getBoundingClientRect();
      const workspaceRect = workspace.getBoundingClientRect();

      return {
        navigationTop: navigationRect.top,
        workspaceBottom: workspaceRect.bottom,
      };
    });
    assert.ok(
      scrolledMetrics.workspaceBottom <= scrolledMetrics.navigationTop,
    );
  } else {
    assert.equal(
      await visibleNavigation.evaluate((element) =>
        element.classList.contains('primary-navigation--desktop'),
      ),
      true,
    );
    assert.equal(navigationMetrics.navigation.position, 'static');
    /** 왼쪽 메뉴와 오른쪽 작업 영역의 분리 및 세로 목적지 순서. */
    const workspace = await page.locator('.workspace').boundingBox();
    assert.ok(workspace && navigationMetrics.navigation.right < workspace.x);
    assert.ok(navigationMetrics.links.every((link, index, links) =>
      index === 0 || link.top >= links[index - 1].bottom,
    ));
    assert.equal(await page.locator('.app-header nav').count(), 0);
  }
}

async function createContext(options = {}) {
  return browser.newContext({
    acceptDownloads: true,
    serviceWorkers: 'block',
    viewport: { height: 900, width: 1440 },
    ...options,
  });
}

async function createPage(context, options = {}) {
  const page = await context.newPage();
  const runtimeErrors = [];

  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      !(
        options.ignoreHttpErrors &&
        message.text().startsWith('Failed to load resource:')
      ) &&
      !options.ignoreConsoleError?.(message.text())
    ) {
      runtimeErrors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => runtimeErrors.push(`pageerror: ${error.message}`));

  return {
    assertNoRuntimeErrors() {
      assert.deepEqual(runtimeErrors, []);
    },
    page,
  };
}

async function routeApi(page, handler) {
  for (const origin of API_ORIGINS) {
    await page.route(`${origin}/**`, async (route, request) => {
      await handler({ request, route, url: new URL(request.url()) });
    });
  }
}

async function seedReceipts(page, entries) {
  await page.addInitScript(
    ({ entries, prefix }) => {
      for (const [kind, jobId, acceptedAt] of entries) {
        localStorage.setItem(`${prefix}${kind}:${jobId}`, JSON.stringify({ acceptedAt }));
      }
    },
    { entries, prefix: RECEIPT_PREFIX },
  );
}

function healthResponse(workerAvailable = true) {
  return { ok: true, worker: { available: workerAvailable } };
}

function videoJob(jobId, displayStatus, overrides = {}) {
  const status = displayStatus === 'expired' ? 'completed' : displayStatus;
  return {
    createdAt: '2026-08-11T00:00:00.000Z',
    displayStatus,
    downloadUrl:
      displayStatus === 'completed' ? `/downloads/${jobId}/file` : null,
    errorCode: displayStatus === 'failed' ? 'EXTRACTION_FAILED' : null,
    jobId,
    message: `video ${displayStatus}`,
    progress: displayStatus === 'completed' ? 100 : displayStatus === 'processing' ? 50 : 0,
    quality: overrides.quality ?? '320',
    retentionDays: 3,
    sourceUrl:
      overrides.sourceUrl ?? `https://www.youtube.com/watch?v=${jobId}`,
    status,
    title: 'title' in overrides ? overrides.title : '영상 요청',
    type: overrides.type ?? 'audio',
    ...overrides,
  };
}

function subtitleJob(jobId, displayStatus, overrides = {}) {
  const status = displayStatus === 'expired' ? 'completed' : displayStatus;
  return {
    createdAt: '2026-08-11T00:00:00.000Z',
    displayStatus,
    downloadUrl:
      'downloadUrl' in overrides ? overrides.downloadUrl : displayStatus === 'completed' ? `/subtitles/jobs/${jobId}/file` : null,
    errorCode: displayStatus === 'failed' ? 'TRANSCRIPTION_FAILED' : null,
    fileName: overrides.fileName ?? 'sample.mp4',
    jobId,
    message: overrides.message ?? `subtitle ${displayStatus}`,
    progress: 'progress' in overrides ? overrides.progress : displayStatus === 'completed' ? 100 : 0,
    retentionDays: 3,
    stage: status,
    status,
    whisperModel: 'base_en',
  };
}

function receiptKey(kind, jobId) {
  return `${RECEIPT_PREFIX}${kind}:${jobId}`;
}

async function receiptCount(page) {
  return page.evaluate((prefix) => {
    let count = 0;
    for (let index = 0; index < localStorage.length; index += 1) {
      if (localStorage.key(index)?.startsWith(prefix)) count += 1;
    }
    return count;
  }, RECEIPT_PREFIX);
}

async function waitForEnabled(locator) {
  try {
    await waitForCondition(async () => !(await locator.isDisabled()));
  } catch (error) {
    const markup = await locator.evaluate((element) => element.outerHTML);
    const bodyText = await locator.page().locator('body').innerText();
    throw new Error(`${error.message}\n${markup}\n${bodyText}`);
  }
}

async function assertAccessibilityDisabled(context, page, accessibleName) {
  const session = await context.newCDPSession(page);
  const tree = await session.send('Accessibility.getFullAXTree');
  const node = tree.nodes.find(
    (candidate) => candidate.name?.value === accessibleName,
  );
  const disabled = node?.properties?.find(
    (property) => property.name === 'disabled',
  );

  assert.equal(disabled?.value?.value, true);
}

async function waitForHistoryCount(page, count) {
  await waitForCondition(async () => (await page.locator('.history-item').count()) === count);
}

async function waitForCondition(condition, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for browser condition.');
}

async function fulfillJson(route, body, status = 200) {
  await route.fulfill({
    body: JSON.stringify(body),
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    status,
  });
}

async function run(name, callback) {
  if (process.env.WEB_SMOKE_FILTER && !name.includes(process.env.WEB_SMOKE_FILTER)) return;
  await callback();
  console.error(`[request-history-smoke] ${name} ok`);
}

async function createStaticServer(root) {
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    const candidate = path.join(root, pathname === '/' ? 'index.html' : pathname);
    const filePath = candidate.startsWith(root) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
      ? candidate
      : path.join(root, 'index.html');
    const extension = path.extname(filePath);
    const contentType = extension === '.js'
      ? 'text/javascript; charset=utf-8'
      : extension === '.css'
        ? 'text/css; charset=utf-8'
        : extension === '.svg'
          ? 'image/svg+xml'
          : 'text/html; charset=utf-8';

    response.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(response);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();

  if (!address || typeof address === 'string') {
    throw new Error('Static server did not expose a TCP address.');
  }

  return {
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    origin: `http://127.0.0.1:${address.port}`,
  };
}
