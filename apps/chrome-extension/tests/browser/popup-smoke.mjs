import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

/** Browser smoke 실행 mode. */
const smokeMode =
  process.env.MYTUBE_EXTRACT_POPUP_SMOKE_MODE ??
  process.env.MEDIA_NEST_POPUP_SMOKE_MODE ??
  'production';
/** Dev smoke 여부. */
const isDevSmoke = smokeMode === 'dev';
/** Browser smoke mode별 기본 WXT output root. */
const defaultExtensionOutputRoot = isDevSmoke ? '.output/chrome-mv3-dev' : '.output/chrome-mv3';
/** WXT output root. */
const extensionOutputRoot = path.resolve(
  process.env.MYTUBE_EXTRACT_EXTENSION_OUTPUT_ROOT ??
    process.env.MEDIA_NEST_EXTENSION_OUTPUT_ROOT ??
    defaultExtensionOutputRoot,
);
/** 실제 MyTube Extract API base URL. */
const realApiBaseUrl =
  process.env.WXT_MYTUBE_EXTRACT_API_BASE_URL ??
  process.env.MYTUBE_EXTRACT_API_BASE_URL ??
  process.env.WXT_MEDIA_NEST_API_BASE_URL ??
  process.env.MEDIA_NEST_API_BASE_URL ??
  'https://mytube-extract-api.codeliners.cc';
/** 가짜 YouTube 썸네일 응답으로 쓸 PNG. 스모크가 실제 YouTube 이미지 서버를 부르지 않게 한다. */
const fakeThumbnailPng = fs.readFileSync(path.resolve('public/icon-128.png'));
/** 저장해 둔 YouTube 검색 결과 페이지. 스모크가 실제 YouTube 검색을 부르지 않게 한다. */
const fakeSearchPageHtml = fs.readFileSync(path.resolve('tests/fixtures/youtube-search/results.html'), 'utf8');
/** 저장해 둔 결과 없음 검색 페이지. */
const fakeNoResultsPageHtml = fs.readFileSync(path.resolve('tests/fixtures/youtube-search/no-results.html'), 'utf8');
/** 지정하면 상태별 Popup 스크린샷을 라이트·다크로 이 폴더에 남긴다. */
const screenshotDirectory =
  process.env.MYTUBE_EXTRACT_POPUP_SCREENSHOT_DIR ?? process.env.MEDIA_NEST_POPUP_SCREENSHOT_DIR ?? '';

if (!['production', 'dev'].includes(smokeMode)) {
  throw new Error(`Unsupported popup smoke mode: ${smokeMode}`);
}

if (!fs.existsSync(path.join(extensionOutputRoot, 'manifest.json'))) {
  throw new Error(createMissingOutputMessage(smokeMode, extensionOutputRoot));
}

/**
 * Built popup에 주입된 MyTube Extract API origin.
 * 빌드는 `.env`의 API 주소도 기본값으로 넣으므로 스모크 프로세스의 환경 변수가 아니라 빌드 결과의 host permission에서 읽는다.
 * 이 origin의 요청은 모두 가짜 응답으로 가로챈다.
 */
const expectedApiOrigin = readBundledApiOrigin(extensionOutputRoot);

await assertRealApiHealth(realApiBaseUrl);
console.error('[popup-smoke] real API health ok');

if (isDevSmoke) {
  await verifyLoadUnpackedPopup(extensionOutputRoot);
  console.error('[popup-smoke] dev load unpacked popup ok');
  console.log(
    JSON.stringify(
      {
        mode: smokeMode,
        outputRoot: extensionOutputRoot,
        realApiHealth: `${realApiBaseUrl}/health`,
        status: 'ok',
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

/** Browser smoke용 static output server. */
const staticServer = await createStaticServer(extensionOutputRoot);

  try {
    await verifyLoadUnpackedPopup(extensionOutputRoot);
    console.error('[popup-smoke] load unpacked popup ok');
    await verifyStageFromSupportedTabFlow(staticServer.origin);
    console.error('[popup-smoke] stage from supported tab flow ok');
    await verifyPasteFieldFlow(staticServer.origin);
    console.error('[popup-smoke] paste field and invalid address flow ok');

    if (screenshotDirectory) {
      await captureStageScreenshots(staticServer.origin, screenshotDirectory);
      console.error(`[popup-smoke] screenshots saved to ${screenshotDirectory}`);
    }

    /** 서버 실패 flow에서 수집한 fake API 요청. */
    const unavailableFakeApiRequests = await verifyServerUnavailableFlow(staticServer.origin);
  console.error('[popup-smoke] server unavailable flow ok');
  /** 접수 거부 flow에서 수집한 fake API 요청. */
  const rejectedFakeApiRequests = await verifyRejectedRequestFlow(staticServer.origin);
  console.error('[popup-smoke] rejected request flow ok');
  await verifyRestoredProgressAndReducedMotion(staticServer.origin);
  console.error('[popup-smoke] restored progress and reduced motion ok');
  /** 다운로드 flow에서 수집한 fake API 요청. */
  const fakeApiRequests = await verifyDownloadFlow(staticServer.origin);
  console.error('[popup-smoke] download flow ok');
  /** 최근 요청 flow에서 수집한 fake API 요청. */
  const recentFakeApiRequests = await verifyRecentRequestsFlow(staticServer.origin);
  console.error('[popup-smoke] recent requests flow ok');
  await verifyProgressBorderFlow(staticServer.origin);
  console.error('[popup-smoke] progress border flow (stage, recent view, search results) ok');
  await verifySettingsFlow(staticServer.origin);
  console.error('[popup-smoke] settings theme and overlay permission flow ok');
  /** 붙여넣은 영상 접수 flow에서 수집한 fake API 요청. */
  const pastedTitleFakeApiRequests = await verifyPastedVideoTitleFlow(staticServer.origin);
  console.error('[popup-smoke] pasted video title after acceptance ok');
  await verifySearchFlow(staticServer.origin);
  console.error('[popup-smoke] search permission and results flow ok');
  /** 검색 결과 요청 flow에서 수집한 fake API 요청 본문. */
  const searchRequestBodies = await verifySearchRequestFlow(staticServer.origin);
  console.error('[popup-smoke] search result request and stage flow ok');
  await verifySearchFailureAndRestoreFlow(staticServer.origin);
  console.error('[popup-smoke] search empty, failure and reopen flow ok');
  await verifySearchPermissionResumeFlow(staticServer.origin);
  console.error('[popup-smoke] search permission resume flow ok');
  await verifySearchNoticeZoom200Flow(staticServer.origin);
  console.error('[popup-smoke] search notice 200% zoom flow ok');
  await verifyZoom200Flow(staticServer.origin);
  console.error('[popup-smoke] 200% zoom flow ok');

  console.log(
    JSON.stringify(
      {
        realApiHealth: `${realApiBaseUrl}/health`,
        mode: smokeMode,
        outputRoot: extensionOutputRoot,
        fakeApiRequests,
        pastedTitleFakeApiRequests,
        recentFakeApiRequests,
        searchRequestBodies,
        rejectedFakeApiRequests,
        unavailableFakeApiRequests,
        status: 'ok',
      },
      null,
      2,
    ),
  );
} finally {
  await staticServer.close();
}

/** 빌드 manifest의 API host permission(`<origin>/*`)에서 번들이 쓰는 API origin을 읽는다. */
function readBundledApiOrigin(outputRoot) {
  /** 빌드된 manifest. */
  const manifest = JSON.parse(fs.readFileSync(path.join(outputRoot, 'manifest.json'), 'utf8'));
  /** API 서버 host permission. 확장이 요청하는 필수 host permission은 API 서버 하나뿐이다. */
  const apiHostPermission = manifest.host_permissions?.[0];

  if (typeof apiHostPermission !== 'string' || !apiHostPermission.endsWith('/*')) {
    throw new Error(`Built manifest has no API host permission: ${JSON.stringify(manifest.host_permissions)}`);
  }

  return new URL(apiHostPermission.slice(0, -2)).origin;
}

/** 실제 MyTube Extract API health endpoint를 확인한다. */
async function assertRealApiHealth(apiBaseUrl) {
  /** health check abort controller. */
  const abortController = new AbortController();
  /** health check timeout. */
  const timeout = setTimeout(() => abortController.abort(), 5000);

  try {
    /** 실제 API health 응답. */
    const response = await fetch(`${apiBaseUrl}/health`, {
      signal: abortController.signal,
    });

    if (!response.ok) {
      throw new Error(`MyTube Extract API health responded with ${response.status}`);
    }

    /** 실제 API health payload. */
    const payload = await response.json();

    if (payload?.ok !== true) {
      throw new Error('MyTube Extract API health payload did not contain ok=true');
    }
  } finally {
    clearTimeout(timeout);
  }
}

/** WXT build output을 load unpacked로 올린 실제 extension popup 렌더링을 확인한다. */
async function verifyLoadUnpackedPopup(outputRoot) {
  /** Chromium user data dir. */
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytube-extract-extension-'));

  await launchAndCloseExtensionContext(userDataDir, outputRoot);

  /** load unpacked extension ID. */
  const extensionId = await readLoadedExtensionId(userDataDir, outputRoot);
  /** Chromium persistent context. */
  const context = await launchExtensionContext(userDataDir, outputRoot);

  try {
    /** 실제 extension popup page. */
    const popupPage = await context.newPage();

    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, {
      timeout: 10000,
      waitUntil: 'domcontentloaded',
    });
    await popupPage.getByRole('img', { name: 'MyTube Extract' }).waitFor({ timeout: 10000 });
    // 확장 페이지 자체가 활성 탭이므로 YouTube 영상이 아니고, 무대 자리에 붙여넣기 칸이 나온다.
    await popupPage.getByLabel('YouTube 주소').waitFor({ timeout: 10000 });
  } finally {
    await closeBrowserContext(context);
  }
}

/** Extension context를 열었다가 닫아 Chrome profile에 extension settings를 flush한다. */
async function launchAndCloseExtensionContext(userDataDir, outputRoot) {
  /** Chromium persistent context. */
  const context = await launchExtensionContext(userDataDir, outputRoot);

  await new Promise((resolve) => setTimeout(resolve, 1000));
  await closeBrowserContext(context);
}

/** Extension이 load unpacked된 Chromium context를 연다. */
function launchExtensionContext(userDataDir, outputRoot) {
  return chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${outputRoot}`,
      `--load-extension=${outputRoot}`,
    ],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
}

/** 지원 YouTube 탭에서 열면 그 영상이 무대에 바로 올라오는지 확인한다. */
async function verifyStageFromSupportedTabFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** 썸네일을 불러오는 page. */
    const page = await browser.newPage({ viewport: { width: 360, height: 600 } });

    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '(2) 브라우저 스모크 영상 - YouTube',
      currentTabUrl: 'https://youtu.be/abc123_DEF0',
      storedOptions: {},
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await page.locator('figure.stage[data-thumbnail="image"]').waitFor({ timeout: 10000 });
    await page.getByText('브라우저 스모크 영상', { exact: true }).waitFor({ timeout: 10000 });
    await expectDownloadButtonDisabled(page, false);
    await expectNoHorizontalOverflow(page);

    /** 무대 썸네일이 실제로 그려졌는지 여부. */
    const thumbnailLoaded = await page
      .locator('.stage__image')
      .evaluate((image) => image.complete && image.naturalWidth > 0);

    if (!thumbnailLoaded) {
      throw new Error('Expected the stage thumbnail image to load.');
    }

    if ((await page.getByLabel('YouTube 주소').count()) !== 0) {
      throw new Error('Expected no paste field while a tab video is on the stage.');
    }

    // 최근 요청이 없으면 무대 아래 줄을 숨긴다.
    if ((await page.locator('.recent-strip').count()) !== 0) {
      throw new Error('Expected no recent request strip without recent requests.');
    }

    // 무대에 영상이 있어도 입력칸 밖에서 붙여넣으면 원본을 바꾼다.
    await dispatchDocumentPaste(page, 'https://vimeo.com/76979871');
    await page.getByLabel('YouTube 주소').waitFor({ timeout: 10000 });
    await expectDownloadButtonDisabled(page, true);

    await page.close();

    /** 썸네일 로드에 실패하는 page. */
    const fallbackPage = await browser.newPage({ viewport: { width: 360, height: 600 } });

    await routeYoutubeThumbnails(fallbackPage, { available: false });
    await installFakeChromeApi(fallbackPage, {
      currentTabTitle: 'YouTube',
      currentTabUrl: 'https://www.youtube.com/shorts/abc123_DEF0',
      storedOptions: {},
    });
    await fallbackPage.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await fallbackPage.locator('figure.stage[data-thumbnail="fallback"]').waitFor({ timeout: 10000 });
    // 탭 제목에서 영상 제목을 얻지 못하면 영상 ID를 보여준다.
    await fallbackPage.getByText('abc123_DEF0', { exact: true }).waitFor({ timeout: 10000 });
    await expectDownloadButtonDisabled(fallbackPage, false);
  } finally {
    await browser.close();
  }
}

/** YouTube가 아닌 탭에서 붙여넣기 칸·잘못된 주소 칸·지우기·유효한 주소 입력을 확인한다. */
async function verifyPasteFieldFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });

  try {
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '예시 페이지',
      currentTabUrl: 'https://example.com/',
      storedOptions: {},
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    /** 붙여넣기 칸의 주소 입력. */
    const sourceInput = page.getByLabel('YouTube 주소');

    await sourceInput.waitFor({ timeout: 10000 });
    await expectDownloadButtonDisabled(page, true);
    await expectPasteKeycaps(page, true);

    await sourceInput.fill('https://vimeo.com/76979871');
    await expectPasteKeycaps(page, false);
    await expectStatusText(page, 'YouTube 영상 주소가 아니에요. 주소를 확인해 주세요.');
    await expectDownloadButtonDisabled(page, true);
    await expectNoHorizontalOverflow(page);

    if ((await sourceInput.getAttribute('aria-invalid')) !== 'true') {
      throw new Error('Expected the paste field to be marked invalid.');
    }

    await page.getByRole('button', { name: '주소 지우기' }).click();

    if ((await sourceInput.inputValue()) !== '' || (await sourceInput.getAttribute('aria-invalid')) !== null) {
      throw new Error('Expected the clear button to empty the paste field.');
    }

    /** 지우기 뒤 포커스가 붙여넣기 칸에 있는지 여부. */
    const sourceInputFocused = await sourceInput.evaluate((input) => document.activeElement === input);

    if (!sourceInputFocused) {
      throw new Error('Expected focus to return to the paste field after clearing.');
    }

    // 키보드 타이핑으로도 원본을 지정할 수 있어야 한다.
    await page.keyboard.type('https://youtu.be/xyz789_GHI1');
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByText('xyz789_GHI1', { exact: true }).waitFor({ timeout: 10000 });
    await expectDownloadButtonDisabled(page, false);
  } finally {
    await browser.close();
  }
}

/** 제목을 모르는 붙여넣은 영상은 접수 뒤 API의 요청 영상 제목을 제목 줄과 기본 파일명에 쓴다. */
async function verifyPastedVideoTitleFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
  /** Fake API 요청 목록. */
  const requests = [];

  try {
    await routeMyTubeExtractApi(page, { createdJobTitle: '붙여넣은 / 공연 영상', healthOk: true, requests });
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '예시 페이지',
      currentTabUrl: 'https://example.com/',
      storedOptions: {},
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.getByLabel('YouTube 주소').fill('https://youtu.be/xyz789_GHI1');
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.locator('.stage-line__text', { hasText: 'xyz789_GHI1' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '추출 시작' }).click();
    await waitForRequestCount(requests, 'POST /downloads', 1);
    // 기본 파일명 규칙대로 경로 구분자는 공백으로 정리된다.
    await page.locator('.stage-line__text', { hasText: '붙여넣은 공연 영상' }).waitFor({ timeout: 10000 });
    await page.locator('figure.stage [data-veil]').waitFor({ state: 'detached', timeout: 5000 });
    await saveScreenshot(page, 'popup-pasted-title-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-pasted-title-dark.png');

    return requests;
  } finally {
    await browser.close();
  }
}

/**
 * 브라우저 200% 확대를 흉내 내 무대·최근 요청·설정 화면의 조작이 넘치거나 가려지지 않는지 확인한다.
 * Popup 창은 최대 800×600 기기 픽셀이라 200%에서는 360px 폭 그대로 보이는 높이가 300 CSS px로 줄어든다.
 * 글자 크기는 모두 px로 정해 브라우저 기본 글꼴 크기 설정 대신 페이지 확대가 실제 확대 경로다.
 */
async function verifyZoom200Flow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** 200% 확대 Popup page. */
    const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 360, height: 300 } });
    /** 최근 요청 줄이 보이도록 저장해 둘 job 생성 시각. */
    const createdAt = new Date().toISOString();

    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '아주 긴 제목의 라이브 공연 풀버전 영상 - YouTube',
      storedOptions: {
        recentDownloadJobs: [
          { createdAt, displayStatus: 'expired', downloadUrl: null, errorCode: null, jobId: 'job-zoom-expired', message: '', progress: 100, quality: '720', retentionDays: 7, sourceUrl: 'https://www.youtube.com/watch?v=explVID0001', status: 'completed', title: '확대 검사용 만료된 아주 긴 제목의 뮤직비디오', type: 'video' },
        ],
      },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '최근 요청 모두 보기' }).waitFor({ timeout: 10000 });
    await expectControlsReachable(page, 'main');
    await saveScreenshot(page, 'popup-zoom200-main-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-zoom200-main-dark.png');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    await page.getByRole('button', { name: '최근 요청 모두 보기' }).click();
    await page.getByRole('heading', { name: '최근 요청' }).waitFor({ timeout: 10000 });
    await expectControlsReachable(page, 'recent');
    await saveScreenshot(page, 'popup-zoom200-recent-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-zoom200-recent-dark.png');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.getByRole('button', { name: '뒤로' }).click();

    await page.getByRole('button', { exact: true, name: '설정' }).click();
    await page.getByRole('heading', { name: '설정' }).waitFor({ timeout: 10000 });
    await expectControlsReachable(page, 'settings');
    await saveScreenshot(page, 'popup-zoom200-settings-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-zoom200-settings-dark.png');
  } finally {
    await browser.close();
  }
}

/** 무대 썸네일 위에 진행·문제 덮개가 없고 추출 버튼 아이콘이 돌지 않는지 확인한다. 진행 중에는 덮개 대신 썸네일 테두리가 진행을 보인다. */
async function expectNoStageVeil(page) {
  if ((await page.locator('figure.stage [data-veil]').count()) !== 0 || (await page.locator('.stage-ring, .extract-button .is-spinning').count()) !== 0) {
    throw new Error('Expected no veil or spinning icon on the stage while the request is in progress.');
  }
}

/**
 * 범위 안의 진행 테두리가 기대한 모양·값·이름을 가졌는지 확인한다. 값을 모르면 aria-valuenow가 없어야 한다.
 * `kind`가 `none`이면 테두리가 없어야 한다.
 */
async function expectProgressBar(scope, { kind, name = null, value = null }) {
  /** 범위 안의 진행 테두리. */
  const bars = scope.getByRole('progressbar');

  if (kind === 'none') {
    await bars.first().waitFor({ state: 'detached', timeout: 10000 });
    return;
  }

  await scope.locator(`.progress-border[data-progress="${kind}"]`).waitFor({ timeout: 10000 });

  /** 테두리의 이름과 값. */
  const actual = await bars.first().evaluate((bar) => ({
    max: bar.getAttribute('aria-valuemax'),
    min: bar.getAttribute('aria-valuemin'),
    name: bar.getAttribute('aria-label'),
    value: bar.getAttribute('aria-valuenow'),
  }));

  if (actual.min !== '0' || actual.max !== '100' || actual.value !== value || (name !== null && actual.name !== name)) {
    throw new Error(`Unexpected progress bar for ${kind}: ${JSON.stringify(actual)} (expected value ${value}, name ${name})`);
  }
}

/** Background가 저장한 최근 요청 목록이 바뀐 것처럼 storage에 새 job 목록을 쓴다. Popup이 storage 변경을 받아 진행 표시를 바꾼다. */
async function publishStoredJobs(page, jobs) {
  await page.evaluate(
    (nextJobs) => new Promise((resolve) => globalThis.chrome.storage.local.set({ recentDownloadJobs: nextJobs }, resolve)),
    jobs,
  );
}

/** 화면의 모든 조작을 스크롤로 불러왔을 때 viewport 안에 들어오고 다른 요소에 가려지지 않는지 확인한다. */
async function expectControlsReachable(page, viewName) {
  await expectNoHorizontalOverflow(page);

  /** 넘치거나 가려진 조작 목록. */
  const problems = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, [role="switch"]')].flatMap((control) => {
      /** 조작의 접근 가능한 이름. */
      const name = control.getAttribute('aria-label') ?? control.textContent?.trim() ?? control.tagName;

      // 글자가 커져 칸을 넘치면 overflow를 숨긴 조상이 조작 일부를 잘라 낸다.
      // 프로그램 스크롤은 숨긴 영역도 움직이므로 위치가 아니라 그 조상이 실제로 넘치는지로 판정한다.
      for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
        /** 조상의 overflow 값. */
        const { overflowX, overflowY } = getComputedStyle(ancestor);
        /** 숨겨진 방향으로 내용이 넘치는지 여부. */
        const overflowsHidden =
          (['hidden', 'clip'].includes(overflowY) && ancestor.scrollHeight > ancestor.clientHeight + 1) ||
          (['hidden', 'clip'].includes(overflowX) && ancestor.scrollWidth > ancestor.clientWidth + 1);

        if (overflowsHidden) {
          return [`${name}: clipped by ${ancestor.className || ancestor.tagName}`];
        }
      }

      control.scrollIntoView({ block: 'center', inline: 'nearest' });

      /** 스크롤 뒤 조작 영역. */
      const rect = control.getBoundingClientRect();

      if (rect.width === 0 || rect.height === 0) {
        return [`${name}: empty box`];
      }

      if (rect.left < 0 || rect.right > window.innerWidth || rect.top < 0 || rect.bottom > window.innerHeight) {
        return [`${name}: outside viewport ${JSON.stringify(rect)}`];
      }

      /** 조작 가운데에서 실제로 포인터를 받는 요소. */
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);

      return hit && (control === hit || control.contains(hit)) ? [] : [`${name}: covered by ${hit?.className ?? hit?.tagName}`];
    }),
  );

  if (problems.length > 0) {
    throw new Error(`Expected every ${viewName} control reachable at 200% zoom, got ${JSON.stringify(problems)}`);
  }
}

/** 상태별 Popup을 라이트·다크 360px 폭으로 캡처한다. */
async function captureStageScreenshots(origin, outputDirectory) {
  fs.mkdirSync(outputDirectory, { recursive: true });

  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    for (const theme of ['light', 'dark']) {
      for (const state of ['stage', 'paste', 'invalid']) {
        /** 캡처할 page. */
        const page = await browser.newPage({ viewport: { width: 360, height: 600 } });

        await routeYoutubeThumbnails(page, { available: true });
        await page.addInitScript((selectedTheme) => {
          window.localStorage.setItem('mytube-extract-popup-theme-preference', selectedTheme);
        }, theme);
        await installFakeChromeApi(page, {
          currentTabTitle: '라이브 세트 풀버전 · 서울 공연에서 아주 길게 붙인 제목 - YouTube',
          currentTabUrl: state === 'stage' ? 'https://www.youtube.com/watch?v=abc123_DEF0' : 'https://example.com/',
          storedOptions: { mode: 'video', resolution: '720' },
        });
        await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

        if (state === 'stage') {
          await page.locator('figure.stage[data-thumbnail="image"]').waitFor({ timeout: 10000 });
        } else {
          await page.getByLabel('YouTube 주소').waitFor({ timeout: 10000 });
        }

        if (state === 'invalid') {
          await page.getByLabel('YouTube 주소').fill('https://vimeo.com/76979871/very/long/path/that/keeps/going');
          await expectStatusText(page, 'YouTube 영상 주소가 아니에요. 주소를 확인해 주세요.');
          await page.locator('body').click({ position: { x: 1, y: 1 } });
        }

        await expectNoHorizontalOverflow(page);
        await page.screenshot({ fullPage: true, path: path.join(outputDirectory, `popup-${state}-${theme}.png`) });
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

/** Built popup에서 API health 실패 상태를 확인한다. */
async function verifyServerUnavailableFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
  /** Fake API 요청 목록. */
  const requests = [];

  try {
    await routeMyTubeExtractApi(page, {
      requests,
      healthOk: false,
    });
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      storedOptions: {
        mode: 'audio',
      },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '추출 시작' }).click();
    // 서버 연결 실패는 구름 아이콘 덮개와 고정 문장으로 일반 실패와 구분된다.
    await page.locator('figure.stage [data-veil="unreachable"]').waitFor({ timeout: 10000 });
    await expectAlertText(page, '서버에 연결할 수 없어요. 서버 상태를 확인하고 다시 시도하세요.');
    // 같은 자리의 추출 버튼이 같은 조건 재시도로 바뀐다.
    await page.getByRole('button', { name: '다시 시도' }).waitFor({ timeout: 10000 });
    await saveScreenshot(page, 'popup-unreachable-light.png');
    await page.getByRole('button', { name: '다시 시도' }).click();
    await waitForRequestCount(requests, 'GET /health', 2);
    await page.locator('figure.stage [data-veil="unreachable"]').waitFor({ timeout: 10000 });

    /** Fake Chrome downloads API가 요청한 URL. */
    const downloadUrl = await page.evaluate(() => globalThis.__myTubeExtractDownloadUrl);

    if (downloadUrl !== null) {
      throw new Error(`Expected no download URL, got ${downloadUrl}`);
    }

    return requests;
  } finally {
    await browser.close();
  }
}

/** Built popup에서 job 기반 supported page 다운로드 시작 흐름을 확인한다. */
async function verifyDownloadFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
  /** Fake API 요청 목록. */
  const requests = [];
  /** Fake API가 받은 요청 본문 목록. */
  const requestBodies = [];

  try {
    await routeMyTubeExtractApi(page, {
      healthDelayMs: 800,
      requestBodies,
      requests,
      healthOk: true,
    });
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '브라우저 스모크 영상 - YouTube',
      storedOptions: {
        mode: 'audio',
      },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('radio', { name: '192 kbps' }).waitFor({ timeout: 10000 });
    // 형식 아이콘을 바꾸면 품질 막대가 해상도 값으로 바뀐다.
    await page.getByRole('radio', { name: '비디오 MP4' }).check();
    await page.getByRole('radio', { name: '1080p' }).check();
    await expectRadioChecked(page, '비디오 MP4');
    await expectRadioChecked(page, '1080p');

    /** 형식·품질 선택 뒤 저장된 옵션. */
    const storedOptions = await page.evaluate(() => globalThis.__myTubeExtractStoredOptions);

    if (storedOptions.mode !== 'video' || storedOptions.resolution !== '1080' || 'sourceUrl' in storedOptions || 'filename' in storedOptions) {
      throw new Error(`Unexpected stored options: ${JSON.stringify(storedOptions)}`);
    }

    await editFilenameWithKeyboard(page);

    await expectDownloadButtonDisabled(page, false);
    await expectDownloadButtonVisibleInViewport(page);
    // 파일명 확정 뒤에도 키보드만으로 추출 버튼까지 이어 간다.
    await page.getByRole('button', { name: '추출 시작' }).focus();
    await page.keyboard.press('Enter');
    // 서버 확인 동안은 썸네일 테두리를 도는 선, 돌지 않는 잠긴 버튼, 잠긴 형식·품질을 보여준다. 썸네일은 어두워지지 않는다.
    await page.locator('.stage-frame .progress-border[data-progress="running"]').waitFor({ timeout: 10000 });
    await expectNoStageVeil(page);
    // 진행 중에는 파일명을 고칠 수 없다.
    if ((await page.getByRole('button', { name: '파일명 바꾸기' }).count()) !== 0) {
      throw new Error('Expected the filename edit button to be hidden while the request is in progress.');
    }

    await page.getByRole('button', { name: '서버 확인 중' }).waitFor({ timeout: 10000 });
    await expectLiveText(page, '서버 확인 중');
    await expectRadiosDisabled(page, true);
    await saveScreenshot(page, 'popup-checking-light.png');
    // 완료는 초록 체크 덮개를 잠깐 보여 준 뒤 준비 상태로 돌아간다.
    await page.locator('figure.stage [data-veil="done"]').waitFor({ timeout: 10000 });
    await expectLiveText(page, '다운로드를 시작했어요');
    await saveScreenshot(page, 'popup-done-light.png');
    await page.locator('figure.stage [data-veil]').waitFor({ state: 'detached', timeout: 5000 });
    await expectDownloadButtonDisabled(page, false);
    await expectRadiosDisabled(page, false);
    // 완료된 요청이 무대 아래 최근 요청 줄에 완료 배지로 올라온다.
    await page.getByRole('button', { name: 'abc123_DEF0, 완료' }).waitFor({ timeout: 10000 });

    /** 최근 요청 줄의 썸네일 수. */
    const recentJobCount = await page.locator('.recent-strip__item').count();

    if (recentJobCount !== 1) {
      throw new Error(`Expected one recent job, got ${recentJobCount}`);
    }

    /** Fake Chrome downloads API가 요청한 URL. */
    const downloadUrl = await page.evaluate(() => globalThis.__myTubeExtractDownloadUrl);
    /** Fake Chrome downloads API가 요청한 filename. */
    const downloadFilename = await page.evaluate(() => globalThis.__myTubeExtractDownloadFilename);

    if (downloadUrl !== `${expectedApiOrigin}/downloads/job-1/file`) {
      throw new Error(`Unexpected download URL: ${downloadUrl}`);
    }

    // 편집한 파일명이 정리되어 형식 확장자와 함께 로컬 저장 이름이 된다.
    if (downloadFilename !== '내 스모크 클립.mp4') {
      throw new Error(`Unexpected download filename: ${downloadFilename}`);
    }

    /** 파일명 편집 뒤 저장소에 남은 옵션. 파일명은 영상별 값이라 저장하지 않는다. */
    const storedOptionsAfterSubmit = await page.evaluate(() => globalThis.__myTubeExtractStoredOptions);

    if ('filename' in storedOptionsAfterSubmit) {
      throw new Error(`Expected the filename not to be stored: ${JSON.stringify(storedOptionsAfterSubmit)}`);
    }

    /** 가짜 API가 받은 job 생성 요청 본문. */
    const createdJobBody = requestBodies.find((body) => body.path === '/downloads');

    if (
      createdJobBody?.body.type !== 'video' ||
      createdJobBody.body.quality !== '1080' ||
      createdJobBody.body.url !== 'https://www.youtube.com/watch?v=abc123_DEF0'
    ) {
      throw new Error(`Unexpected job create body: ${JSON.stringify(createdJobBody)}`);
    }

    // 더보기로 recent 화면을 열어 완료 요청을 다시 내려받는다.
    await page.evaluate(() => {
      globalThis.__myTubeExtractDownloadUrl = null;
      globalThis.__myTubeExtractDownloadFilename = null;
    });
    await page.getByRole('button', { name: '최근 요청 모두 보기' }).click();
    await page.getByRole('heading', { name: '최근 요청' }).waitFor({ timeout: 10000 });
    await expectFocused(page, page.getByRole('button', { name: '뒤로' }), 'the back button after opening the recent view');
    await page.getByRole('button', { name: '다시 다운로드' }).click();
    await page.waitForFunction(() => globalThis.__myTubeExtractDownloadUrl !== null, null, { timeout: 10000 });
    await expectLiveText(page, '다운로드를 다시 시작했어요');

    /** 다시 다운로드가 요청한 URL과 파일명. 제목을 모르는 job이라 영상 ID 기반 기본 이름이다. */
    const redownload = await page.evaluate(() => ({ filename: globalThis.__myTubeExtractDownloadFilename, url: globalThis.__myTubeExtractDownloadUrl }));

    if (redownload.url !== `${expectedApiOrigin}/downloads/job-1/file` || redownload.filename !== 'abc123_DEF0.mp4') {
      throw new Error(`Unexpected redownload: ${JSON.stringify(redownload)}`);
    }

    if (requestBodies.filter((body) => body.path === '/downloads').length !== 1) {
      throw new Error('Expected the redownload not to create a new job.');
    }

    // 뒤로 버튼으로 무대 화면에 돌아오고, 포커스는 더보기 버튼으로 돌아온다.
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await expectFocused(page, page.getByRole('button', { name: '최근 요청 모두 보기' }), 'the more button after returning to the stage');

    return requests;
  } finally {
    await browser.close();
  }
}

/** 연필 → 입력 → Enter 확정을 키보드로만 진행한다. 빈 값 확정은 제목 기반 기본 이름으로 돌아간다. */
async function editFilenameWithKeyboard(page) {
  /** 제목 줄의 연필 버튼. */
  const editButton = page.getByRole('button', { name: '파일명 바꾸기' });
  /** 편집 중 파일명 입력칸. */
  const filenameInput = page.getByRole('textbox', { name: '파일명' });

  await editButton.focus();
  await page.keyboard.press('Enter');
  await filenameInput.waitFor({ timeout: 10000 });

  if ((await filenameInput.inputValue()) !== '브라우저 스모크 영상') {
    throw new Error(`Expected the edit to start from the default name, got ${await filenameInput.inputValue()}`);
  }

  // 입력칸 옆에 지금 형식의 확장자가 보인다.
  await page.getByText('.mp4', { exact: true }).waitFor({ timeout: 10000 });
  await expectNoHorizontalOverflow(page);
  await saveScreenshot(page, 'popup-filename-editing-light.png');

  // 비우고 확정하면 기본 이름으로 돌아간다.
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await editButton.waitFor({ timeout: 10000 });
  await page.getByText('브라우저 스모크 영상', { exact: true }).waitFor({ timeout: 10000 });

  if (!(await editButton.evaluate((button) => button === document.activeElement))) {
    throw new Error('Expected focus to return to the filename edit button after committing.');
  }

  // 다시 열어 새 이름을 입력하고 Enter로 확정한다. 경로 구분자는 정리된다.
  await page.keyboard.press('Enter');
  await filenameInput.waitFor({ timeout: 10000 });
  await page.keyboard.type('내/스모크 클립');
  await page.keyboard.press('Enter');
  await page.getByText('내 스모크 클립', { exact: true }).waitFor({ timeout: 10000 });

  if ((await page.locator('.recent-strip').count()) !== 0) {
    throw new Error('Expected Enter in the filename input to confirm the name, not submit the request.');
  }
}

/** Built popup에서 서버가 접수를 거부한 실패 덮개와 같은 조건 재시도를 확인한다. */
async function verifyRejectedRequestFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
  /** Fake API 요청 목록. */
  const requests = [];
  /** Fake API가 받은 요청 본문 목록. */
  const requestBodies = [];

  try {
    await routeMyTubeExtractApi(page, {
      createRejectMessage: '지원하지 않는 영상이에요.',
      healthOk: true,
      requestBodies,
      requests,
    });
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '거부되는 영상 - YouTube',
      storedOptions: { mode: 'video', resolution: '720' },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '추출 시작' }).click();
    // 접수 거부는 어두운 덮개 위 경고 아이콘과 서버가 준 이유 한 줄이다.
    await page.locator('figure.stage [data-veil="failed"]').waitFor({ timeout: 10000 });
    await expectAlertText(page, '지원하지 않는 영상이에요.');
    await page.getByRole('button', { name: '다시 시도' }).waitFor({ timeout: 10000 });
    await expectRadiosDisabled(page, false);
    await saveScreenshot(page, 'popup-failed-light.png');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-failed-dark.png');

    await page.getByRole('button', { name: '다시 시도' }).click();
    await waitForRequestCount(requests, 'POST /downloads', 2);
    await page.locator('figure.stage [data-veil="failed"]').waitFor({ timeout: 10000 });

    /** 두 번의 job 생성 요청 본문. */
    const createBodies = requestBodies.filter((item) => item.path === '/downloads').map((item) => JSON.stringify(item.body));

    if (createBodies.length !== 2 || createBodies[0] !== createBodies[1] || !createBodies[0].includes('"quality":"720"')) {
      throw new Error(`Expected the retry to resend the same request, got ${JSON.stringify(createBodies)}`);
    }

    return requests;
  } finally {
    await browser.close();
  }
}

/** 다시 연 Popup이 같은 영상의 진행 단계를 최근 값부터 복원하고, 줄어든 동작 설정에서 도는 선과 채움 전환을 멈추는지 확인한다. */
async function verifyRestoredProgressAndReducedMotion(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** 복원할 진행 상태와 기대하는 테두리·안내 문장. */
  const cases = [
    { announcement: '대기 중', bar: { kind: 'running', value: null }, progress: 0, status: 'queued' },
    { announcement: '받는 중', bar: { kind: 'filled', value: '50' }, progress: 50, status: 'processing' },
  ];

  try {
    for (const { announcement, bar, progress, status } of cases) {
      for (const reducedMotion of ['no-preference', 'reduce']) {
        /** 상태를 복원할 page. */
        const page = await browser.newPage({ reducedMotion, viewport: { width: 360, height: 600 } });

        await routeYoutubeThumbnails(page, { available: true });
        await installFakeChromeApi(page, {
          currentTabTitle: '진행 중인 영상 - YouTube',
          storedOptions: {
            mode: 'audio',
            recentDownloadJobs: [
              {
                createdAt: new Date().toISOString(),
                displayStatus: status,
                downloadUrl: null,
                errorCode: null,
                jobId: `job-${status}`,
                message: '진행 중입니다.',
                progress,
                quality: '192',
                retentionDays: 7,
                sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
                status,
                title: null,
                type: 'audio',
              },
            ],
          },
        });
        await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

        // 다시 연 Popup은 처음부터 다시 시작한 것처럼 보이지 않고 최근 값부터 보인다.
        await expectProgressBar(page.locator('.stage-frame'), { ...bar, name: '추출 진행률' });
        await page.getByRole('button', { exact: true, name: announcement }).waitFor({ timeout: 10000 });
        await expectLiveText(page, announcement);
        await expectDownloadButtonState(page, announcement, true);
        await expectRadiosDisabled(page, true);
        await expectNoStageVeil(page);

        /** 도는 선·채움 전환·추출 버튼 아이콘의 동작. */
        const motion = await page.evaluate(() => {
          /** 테두리 길이 요소. 도는 선이거나 찬 길이다. */
          const arc = document.querySelector('.stage-frame .progress-border__run, .stage-frame .progress-border__fill');
          /** 추출 버튼 아이콘. */
          const buttonIcon = document.querySelector('.extract-button .icon');
          /** 계산된 스타일. */
          const arcStyle = getComputedStyle(arc);

          return {
            animation: arcStyle.animationName,
            buttonIconAnimation: getComputedStyle(buttonIcon).animationName,
            transitionDuration: arcStyle.transitionDuration,
            transitionTimingFunction: arcStyle.transitionTimingFunction,
          };
        });

        // 버튼 아이콘은 어느 설정에서도 돌지 않는다.
        if (motion.buttonIconAnimation !== 'none') {
          throw new Error(`Expected the extract button icon not to spin for ${status}/${reducedMotion}: ${JSON.stringify(motion)}`);
        }

        if (bar.kind === 'running') {
          // 도는 선: 기본 설정에서는 계속 돌고, 줄어든 동작에서는 멈춘 짧은 선으로 남는다.
          if (reducedMotion === 'reduce' ? motion.animation !== 'none' : motion.animation === 'none') {
            throw new Error(`Unexpected running-line animation for ${status}/${reducedMotion}: ${JSON.stringify(motion)}`);
          }

          if (await page.locator('.stage-frame .progress-border__run').count() !== 1) {
            throw new Error(`Expected the short line to stay visible for ${status}/${reducedMotion}.`);
          }
        } else if (reducedMotion === 'reduce' ? motion.transitionDuration !== '0s' : motion.transitionDuration !== '0.3s' || motion.transitionTimingFunction !== 'ease-out') {
          // 찬 길이: 새 값은 0.3초 ease-out으로 채우고, 줄어든 동작에서는 바로 바뀐다.
          throw new Error(`Unexpected fill transition for ${status}/${reducedMotion}: ${JSON.stringify(motion)}`);
        }

        if (reducedMotion === 'no-preference') {
          await saveScreenshot(page, `popup-${status}-light.png`);
          await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
          await saveScreenshot(page, `popup-${status}-dark.png`);
        }

        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

/** 저장된 여러 상태의 최근 요청으로 실패한 요청이 숨겨지는지, 무대 아래 줄의 배지, recent 화면의 항목별 행동, 다시 요청 재제출, 빈 상태를 확인한다. */
async function verifyRecentRequestsFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Fake API 요청 목록. */
  const requests = [];
  /** Fake API가 받은 요청 본문 목록. */
  const requestBodies = [];
  /** 생성 시각 기준. 최신순 정렬이 고정되도록 1분씩 앞당긴다. */
  const now = Date.now();

  /** 저장해 둘 최근 job을 만든다. */
  function createStoredJob(index, overrides) {
    return {
      createdAt: new Date(now - index * 60_000).toISOString(),
      displayStatus: overrides.status,
      downloadUrl: null,
      errorCode: null,
      message: '',
      progress: null,
      quality: '192',
      retentionDays: 7,
      sourceUrl: null,
      title: null,
      type: 'audio',
      ...overrides,
    };
  }

  try {
    /** 최근 요청이 있는 page. */
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } });

    await routeMyTubeExtractApi(page, { requestBodies, requests, healthOk: true });
    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '무대 영상 - YouTube',
      storedOptions: {
        mode: 'audio',
        recentDownloadJobs: [
          createStoredJob(0, { jobId: 'job-processing', progress: 42, sourceUrl: 'https://www.youtube.com/watch?v=procVID0001', status: 'processing', title: '처리 중인 라이브' }),
          createStoredJob(1, { errorCode: 'EXTRACTION_FAILED', jobId: 'job-failed', message: '추출하지 못했어요.', quality: '720', sourceUrl: 'https://www.youtube.com/watch?v=failVID0001', status: 'failed', title: '실패한/뮤직비디오', type: 'video' }),
          createStoredJob(2, { displayStatus: 'expired', downloadUrl: null, jobId: 'job-expired', sourceUrl: 'https://youtu.be/explVID0001', status: 'completed', title: '만료된 강의' }),
          // 원본 주소·제목 필드가 생기기 전에 저장된 예전 완료 job.
          createStoredJob(3, { downloadUrl: `${expectedApiOrigin}/downloads/job-1/file`, jobId: 'job-legacy', quality: '720', sourceUrl: undefined, status: 'completed', title: undefined, type: 'video' }),
          createStoredJob(4, { jobId: 'job-queued', sourceUrl: 'https://www.youtube.com/watch?v=queuVID0001', status: 'queued', title: '대기 중인 팟캐스트' }),
        ],
      },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    // 무대 아래 줄은 최신 세 개와 더보기 버튼만 보여준다.
    await page.getByRole('button', { name: '처리 중인 라이브, 받는 중' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '만료된 강의, 만료됨' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '비디오 MP4, 완료' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '최근 요청 모두 보기' }).waitFor({ timeout: 10000 });

    /** 무대 아래 줄의 배지 상태. */
    const stripStates = await page.locator('.recent-strip__thumb').evaluateAll((items) => items.map((item) => item.dataset.state));

    if (JSON.stringify(stripStates) !== JSON.stringify(['processing', 'expired', 'completed'])) {
      throw new Error(`Unexpected recent strip states: ${JSON.stringify(stripStates)}`);
    }

    // 무대 아래 줄의 썸네일에는 진행 테두리도 모서리 배지도 없다.
    if ((await page.locator('.recent-strip .progress-border, .recent-badge').count()) !== 0) {
      throw new Error('Expected neither a progress border nor a badge on the recent strip thumbnails.');
    }

    // 다른 영상의 진행은 무대를 바꾸지 않는다.
    await expectDownloadButtonState(page, '추출 시작', false);
    await expectNoStageVeil(page);
    await saveScreenshot(page, 'popup-recent-strip-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-recent-strip-dark.png');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    // 실패한 요청은 저장돼 있어도 줄에 나오지 않는다.
    if ((await page.getByRole('button', { name: /실패/ }).count()) !== 0) {
      throw new Error('Expected no failed request in the recent strip.');
    }

    // 썸네일을 눌러도 recent 화면이 열린다.
    await page.getByRole('button', { name: '만료된 강의, 만료됨' }).click();
    await page.getByRole('heading', { name: '최근 요청' }).waitFor({ timeout: 10000 });

    /** recent 화면 항목별 상태명과 행동 이름. */
    const rows = await page.locator('.recent-row').evaluateAll((items) =>
      items.map((item) => ({
        action: item.querySelector('button')?.getAttribute('aria-label') ?? null,
        id: item.dataset.jobId,
        state: item.querySelector('.recent-row__state')?.textContent ?? '',
        thumbnail: item.querySelector('.video-thumb')?.dataset.thumbnail,
        title: item.querySelector('.recent-row__title')?.textContent ?? '',
      })),
    );
    /** 기대하는 항목. 예전 job은 형식 이름을 제목으로, 중립 배경을 썸네일로 쓴다. */
    const expectedRows = [
      { action: null, id: 'job-processing', state: '받는 중', thumbnail: 'image', title: '처리 중인 라이브' },
      { action: '다시 요청', id: 'job-expired', state: '만료됨', thumbnail: 'image', title: '만료된 강의' },
      { action: '다시 다운로드', id: 'job-legacy', state: '완료', thumbnail: 'fallback', title: '비디오 MP4' },
      { action: null, id: 'job-queued', state: '대기 중', thumbnail: 'image', title: '대기 중인 팟캐스트' },
    ];

    if (JSON.stringify(rows) !== JSON.stringify(expectedRows)) {
      throw new Error(`Unexpected recent rows: ${JSON.stringify(rows)}`);
    }

    // 진행 중인 요청은 같은 테두리를 두르고, 끝났거나 만료된 요청에는 테두리도 모서리 배지도 없다.
    await expectProgressBar(page.locator('[data-job-id="job-processing"]'), { kind: 'filled', name: '처리 중인 라이브, 추출 진행률', value: '42' });
    await expectProgressBar(page.locator('[data-job-id="job-queued"]'), { kind: 'running', name: '대기 중인 팟캐스트, 추출 진행률', value: null });

    if ((await page.locator('[data-job-id="job-expired"] .progress-border, [data-job-id="job-legacy"] .progress-border, .recent-badge').count()) !== 0) {
      throw new Error('Expected no border on finished or expired requests and no corner badge on the recent view.');
    }

    await expectNoHorizontalOverflow(page);
    await saveScreenshot(page, 'popup-recent-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-recent-dark.png');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    // 만료 항목의 다시 요청은 job의 원본·형식·품질로 새 job을 만들고, 파일명은 기본 이름을 쓴다.
    await page.locator('[data-job-id="job-expired"]').getByRole('button', { name: '다시 요청' }).click();
    await waitForRequestCount(requests, 'POST /downloads', 1);
    await page.waitForFunction(() => globalThis.__myTubeExtractDownloadFilename !== null, null, { timeout: 10000 });
    await expectLiveText(page, '다시 요청했어요');

    /** 다시 요청으로 만든 job 생성 요청 본문. */
    const retryBody = requestBodies.find((body) => body.path === '/downloads')?.body;
    /** 다시 요청한 job이 완료되어 저장된 파일명. */
    const retryFilename = await page.evaluate(() => globalThis.__myTubeExtractDownloadFilename);

    if (retryBody?.type !== 'audio' || retryBody.quality !== '192' || retryBody.url !== 'https://youtu.be/explVID0001' || retryFilename !== '만료된 강의.mp3') {
      throw new Error(`Unexpected retry: ${JSON.stringify({ retryBody, retryFilename })}`);
    }

    // 새 job이 목록 맨 위에 생긴다.
    await page.locator('.recent-row').first().and(page.locator('[data-job-id="job-1"]')).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.close();

    /** 최근 요청이 없는 page. 무대 아래 줄을 숨긴다. */
    const emptyPage = await browser.newPage({ viewport: { width: 360, height: 600 } });

    await routeYoutubeThumbnails(emptyPage, { available: true });
    await installFakeChromeApi(emptyPage, { currentTabTitle: '무대 영상 - YouTube', storedOptions: {} });
    await emptyPage.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await emptyPage.locator('figure.stage').waitFor({ timeout: 10000 });
    await emptyPage.getByRole('button', { name: '추출 시작' }).waitFor({ timeout: 10000 });

    if ((await emptyPage.locator('.recent-strip').count()) !== 0) {
      throw new Error('Expected no recent request strip without recent requests.');
    }

    return requests;
  } finally {
    await browser.close();
  }
}

/**
 * 가짜 진행률(값 없음 → 42 → 100 → 완료)이 무대, 최근 요청 화면, 검색 결과에서 같은 테두리로 보이는지 확인한다.
 * 진행 테두리는 썸네일 바깥을 위쪽 가운데에서 시계 방향으로 두르고, 무대 아래 최근 요청 줄에는 표시가 없다.
 * Background가 저장하는 최근 요청 목록을 storage에 직접 써서 폴링마다 값이 바뀌는 것을 흉내 낸다.
 */
async function verifyProgressBorderFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** 무대 영상 주소. 활성 탭 영상이라 무대에 오른다. */
  const stageVideoUrl = 'https://www.youtube.com/watch?v=abc123_DEF0';
  /** 생성 시각 기준. */
  const now = Date.now();

  /** 무대 영상의 job을 지정한 상태로 만든다. */
  function stageJob(overrides) {
    return {
      createdAt: new Date(now).toISOString(),
      displayStatus: overrides.status,
      downloadUrl: null,
      errorCode: null,
      jobId: 'job-progress',
      message: '',
      progress: null,
      quality: '192',
      retentionDays: 7,
      sourceUrl: stageVideoUrl,
      status: 'processing',
      title: '진행 표시 영상',
      type: 'audio',
      ...overrides,
    };
  }

  /** 무대 아래 줄에 함께 올라오는 이전 완료 요청. */
  const olderJob = {
    ...stageJob({ status: 'completed' }),
    createdAt: new Date(now - 60_000).toISOString(),
    downloadUrl: `${expectedApiOrigin}/downloads/job-older/file`,
    jobId: 'job-older',
    progress: 100,
    sourceUrl: 'https://www.youtube.com/watch?v=olderVID001',
    title: '이전에 받은 영상',
  };

  try {
    /** 무대·최근 요청 화면 page. */
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } });

    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '진행 표시 영상 - YouTube',
      storedOptions: { mode: 'audio', recentDownloadJobs: [stageJob({ progress: null }), olderJob] },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    /** 무대 썸네일 상자. */
    const stage = page.locator('.stage-frame');

    // 값 없음: 도는 선이다. 썸네일은 어두워지지 않고 퍼센트 숫자와 모서리 배지가 없다.
    await expectProgressBar(stage, { kind: 'running', name: '추출 진행률', value: null });
    await expectNoStageVeil(page);
    await expectLiveText(page, '대기 중');
    await expectDownloadButtonState(page, '대기 중', true);

    /** 테두리와 무대 썸네일의 위치, 경로 시작점·방향. */
    const geometry = await page.evaluate(() => {
      /** 테두리 상자. */
      const barBox = document.querySelector('.stage-frame .progress-border').getBoundingClientRect();
      /** 무대 썸네일 상자. */
      const thumbBox = document.querySelector('figure.stage').getBoundingClientRect();
      /** 테두리 선 경로. */
      const path = document.querySelector('.stage-frame .progress-border__track');
      /** 경로의 시작점과 조금 간 점. */
      const start = path.getPointAtLength(0);
      const ahead = path.getPointAtLength(8);

      return {
        aheadMovesRight: ahead.x > start.x && Math.abs(ahead.y - start.y) < 0.5,
        outsideBottom: barBox.bottom - thumbBox.bottom,
        outsideLeft: thumbBox.left - barBox.left,
        outsideRight: barBox.right - thumbBox.right,
        outsideTop: thumbBox.top - barBox.top,
        startsAtTopCenter: Math.abs(start.x - barBox.width / 2) < 0.5 && start.y < 3,
      };
    });

    if (
      !geometry.startsAtTopCenter ||
      !geometry.aheadMovesRight ||
      [geometry.outsideTop, geometry.outsideRight, geometry.outsideBottom, geometry.outsideLeft].some((outside) => Math.abs(outside - 5) > 0.5)
    ) {
      throw new Error(`Expected the border outside the thumbnail, starting at the top center and going clockwise: ${JSON.stringify(geometry)}`);
    }

    // 무대 아래 최근 요청 줄의 썸네일에는 테두리도 배지도 없다.
    if ((await page.locator('.recent-strip .progress-border, .recent-badge').count()) !== 0) {
      throw new Error('Expected neither a border nor a badge on the recent strip thumbnails.');
    }

    await saveScreenshot(page, 'popup-progress-unknown-light.png');

    // 42%: 실제 값만큼 찬 테두리다. 다음 값으로 넘어가도 같은 요소가 0.3초 ease-out으로 채워진다.
    await publishStoredJobs(page, [stageJob({ progress: 42 }), olderJob]);
    await expectProgressBar(stage, { kind: 'filled', name: '추출 진행률', value: '42' });
    await expectLiveText(page, '받는 중');
    await expectDownloadButtonState(page, '받는 중', true);

    /** 채움 길이와 전환 속성. */
    const fill = await page.evaluate(() => {
      /** 찬 길이 경로. */
      const arc = document.querySelector('.stage-frame .progress-border__fill');

      return { dasharray: arc.style.strokeDasharray, duration: getComputedStyle(arc).transitionDuration, easing: getComputedStyle(arc).transitionTimingFunction };
    });

    if (!/^42[ ,]/.test(fill.dasharray) || fill.duration !== '0.3s' || fill.easing !== 'ease-out') {
      throw new Error(`Expected the border filled to 42 with a 0.3s ease-out transition: ${JSON.stringify(fill)}`);
    }

    await saveScreenshot(page, 'popup-progress-42-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-progress-42-dark.png');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

    // 값이 자라도 live region 문장은 그대로다: 퍼센트마다 읽지 않는다.
    await publishStoredJobs(page, [stageJob({ progress: 77 }), olderJob]);
    await expectProgressBar(stage, { kind: 'filled', name: '추출 진행률', value: '77' });
    await expectLiveText(page, '받는 중');

    // 최근 요청 화면: 같은 테두리, 상태는 글자로 보인다.
    await page.getByRole('button', { name: '최근 요청 모두 보기' }).click();
    await page.getByRole('heading', { name: '최근 요청' }).waitFor({ timeout: 10000 });

    /** 무대 영상의 최근 요청 줄. */
    const row = page.locator('.recent-row[data-job-id="job-progress"]');

    await expectProgressBar(row, { kind: 'filled', name: '진행 표시 영상, 추출 진행률', value: '77' });
    await row.getByText('받는 중', { exact: true }).waitFor({ timeout: 10000 });
    await saveScreenshot(page, 'popup-progress-recent-light.png');

    await publishStoredJobs(page, [stageJob({ progress: 100 }), olderJob]);
    await expectProgressBar(row, { kind: 'running', name: '진행 표시 영상, 추출 진행률', value: null });
    await row.getByText('마무리 중', { exact: true }).waitFor({ timeout: 10000 });

    await publishStoredJobs(page, [stageJob({ displayStatus: 'completed', downloadUrl: `${expectedApiOrigin}/downloads/job-progress/file`, progress: 100, status: 'completed' }), olderJob]);
    await expectProgressBar(row, { kind: 'none' });
    await row.getByText('완료', { exact: true }).waitFor({ timeout: 10000 });

    if ((await page.locator('.progress-border, .recent-badge').count()) !== 0) {
      throw new Error('Expected no border and no corner badge once every request is done.');
    }

    // 무대로 돌아오면 완료는 초록 덮개, 진행 테두리는 없다.
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('figure.stage [data-veil="done"]').waitFor({ timeout: 10000 });
    await expectProgressBar(stage, { kind: 'none' });
    await page.locator('figure.stage [data-veil]').waitFor({ state: 'detached', timeout: 5000 });
    await page.close();

    /** 검색 결과 page. */
    const searchPage = await browser.newPage({ viewport: { width: 360, height: 640 } });

    /** 검색 결과 페이지가 요청된 횟수. */
    let searchRequestCount = 0;

    await routeYoutubeThumbnails(searchPage, { available: true });
    await searchPage.route('https://www.youtube.com/results**', (route) => {
      searchRequestCount += 1;

      return route.fulfill({
        body: fakeSearchPageHtml,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/html; charset=utf-8' },
        status: 200,
      });
    });
    await installFakeChromeApi(searchPage, {
      currentTabTitle: '예시 페이지',
      currentTabUrl: 'https://example.com/',
      storedOptions: { mode: 'audio' },
      youtubePermissionGranted: true,
    });
    await searchPage.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await searchPage.getByRole('button', { name: 'YouTube 검색' }).click();
    await searchPage.getByRole('textbox', { name: 'YouTube 검색' }).fill('토마토 파스타 만들기');
    // 입력하는 동안에는 검색하지 않고, Enter를 눌러야 검색한다.
    await searchPage.waitForTimeout(500);

    if (searchRequestCount !== 0) {
      throw new Error('Expected no search request before Enter, got ' + String(searchRequestCount));
    }

    await searchPage.keyboard.press('Enter');
    await searchResultRows(searchPage).first().waitFor({ timeout: 10000 });

    /** 진행을 지켜볼 결과 줄. */
    const resultRow = searchResultRows(searchPage).first();
    /** 그 결과의 영상 ID. */
    const videoId = String(await resultRow.getAttribute('data-video-id'));
    /** 그 결과의 제목. */
    const title = (await resultRow.locator('.search-row__title').textContent()) ?? '';
    /** 그 결과 영상의 job을 지정한 상태로 만든다. */
    const resultJob = (overrides) => stageJob({ jobId: 'job-result', sourceUrl: `https://www.youtube.com/watch?v=${videoId}`, title, ...overrides });

    await publishStoredJobs(searchPage, [resultJob({ progress: null })]);
    await expectProgressBar(resultRow, { kind: 'running', name: `${title}, 추출 진행률`, value: null });
    await expectProgressBarOutsideThumbnail(resultRow.locator('.search-row__thumb'), resultRow.locator('.progress-border'));

    // 진행 중에는 다운로드 버튼이 없고, 상태는 글자로 보이지 않는다(보조 기술에만 전한다).
    if ((await resultRow.getByRole('button', { name: `${title}, 다운로드` }).count()) !== 0) {
      throw new Error('Expected no download button while the result is in progress.');
    }

    await publishStoredJobs(searchPage, [resultJob({ progress: 42 })]);
    await expectProgressBar(resultRow, { kind: 'filled', name: `${title}, 추출 진행률`, value: '42' });

    /** 결과 줄의 상태 줄이 눈에 보이는지 여부와 문장. */
    const visibleStatus = await resultRow.locator('.search-row__status').evaluate((status) => ({
      text: status.textContent,
      visible: status.getBoundingClientRect().width > 1,
    }));

    if (visibleStatus.text !== '받는 중' || visibleStatus.visible) {
      throw new Error(`Expected the in-progress state to reach assistive technology only: ${JSON.stringify(visibleStatus)}`);
    }

    await saveThemedScreenshots(searchPage, 'popup-search-progress');

    await publishStoredJobs(searchPage, [resultJob({ progress: 100 })]);
    await expectProgressBar(resultRow, { kind: 'running', name: `${title}, 추출 진행률`, value: null });

    await publishStoredJobs(searchPage, [resultJob({ displayStatus: 'completed', downloadUrl: `${expectedApiOrigin}/downloads/job-result/file`, progress: 100, status: 'completed' })]);
    await expectProgressBar(resultRow, { kind: 'none' });
    await resultRow.getByText('완료', { exact: true }).waitFor({ timeout: 10000 });
    await resultRow.getByRole('button', { name: `${title}, 다운로드` }).waitFor({ timeout: 10000 });
    await expectNoHorizontalOverflow(searchPage);
  } finally {
    await browser.close();
  }
}

/** 진행 테두리가 썸네일 바깥을 둘러싸고 있는지 확인한다. */
async function expectProgressBarOutsideThumbnail(thumbnail, bar) {
  /** 썸네일과 테두리 상자. */
  const boxes = { bar: await bar.boundingBox(), thumbnail: await thumbnail.boundingBox() };

  if (!boxes.bar || !boxes.thumbnail || boxes.bar.x > boxes.thumbnail.x - 4.5 || boxes.bar.y > boxes.thumbnail.y - 4.5 || boxes.bar.width < boxes.thumbnail.width + 9.5 || boxes.bar.height < boxes.thumbnail.height + 9.5) {
    throw new Error(`Expected the border to surround the thumbnail: ${JSON.stringify(boxes)}`);
  }
}

/** 돋보기 → 권한 안내 → Chrome 권한 → 검색 중 → 결과 목록과 무대 복귀를 가짜 결과 페이지로 확인한다. */
async function verifySearchFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** YouTube 쿠키가 있는 사용자의 context. */
    const context = await browser.newContext({ viewport: { width: 360, height: 600 } });

    await context.addCookies([
      { domain: '.youtube.com', name: 'SMOKE_LOGIN', path: '/', sameSite: 'None', secure: true, value: 'signed-in' },
    ]);

    /** Browser page. */
    const page = await context.newPage();
    /** 검색 결과 페이지 요청 목록. */
    const searchRequests = [];
    /** 붙잡아 둔 검색 응답을 보내는 함수. */
    let respondToSearch = () => {};
    /** 검색 응답을 보내도 되는 시점. */
    const searchResponseReleased = new Promise((resolve) => {
      respondToSearch = resolve;
    });

    await routeYoutubeThumbnails(page, { available: true });
    await page.route('https://www.youtube.com/results**', async (route) => {
      searchRequests.push({ headers: await route.request().allHeaders(), url: new URL(route.request().url()) });
      // 검색 중 화면을 볼 수 있게 검사가 풀어 줄 때까지 답하지 않는다.
      await searchResponseReleased;
      await route.fulfill({
        body: fakeSearchPageHtml,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/html; charset=utf-8' },
        status: 200,
      });
    });
    await installFakeChromeApi(page, {
      currentTabTitle: '무대 영상 - YouTube',
      holdPermissionRequest: true,
      storedOptions: { mode: 'video', resolution: '720' },
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'YouTube 검색' }).click();

    // 화면 전체가 검색 화면으로 바뀌고 바로 입력할 수 있다.
    /** 검색칸. */
    const searchInput = page.getByRole('textbox', { name: 'YouTube 검색' });

    await expectFocused(page, searchInput, 'search input');

    if ((await page.locator('figure.stage').count()) !== 0) {
      throw new Error('Expected the search view to replace the stage.');
    }

    await expectRadioChecked(page, '비디오 MP4');
    await expectRadioChecked(page, '720p');
    await saveThemedScreenshots(page, 'popup-search-open');

    // 빈 검색어는 아무 일도 하지 않는다.
    await page.keyboard.type('   ');
    await page.keyboard.press('Enter');
    await expectSearchState(page, 'idle');
    await searchInput.fill('토마토 파스타 만들기');
    await page.keyboard.press('Enter');

    // 처음 검색하면 이유를 먼저 보여 주고, 버튼을 누르기 전에는 Chrome 권한을 요청하지 않는다.
    /** 허용하고 검색 버튼. */
    const allowButton = page.getByRole('button', { name: '허용하고 검색' });

    await page.getByRole('heading', { name: 'YouTube 접근을 허용해 주세요' }).waitFor({ timeout: 10000 });
    await expectNoHorizontalOverflow(page);
    await saveThemedScreenshots(page, 'popup-search-permission');

    if (await page.evaluate(() => Boolean(globalThis.__myTubeExtractAnswerPermissionRequest))) {
      throw new Error('Expected no Chrome permission request before the user agrees.');
    }

    // 거부하면 안내 화면에 남아 다시 허용할 수 있다.
    await allowButton.click();
    await page.evaluate(() => globalThis.__myTubeExtractAnswerPermissionRequest(false));
    await expectSearchState(page, 'permission');

    if (searchRequests.length !== 0) {
      throw new Error('Expected no YouTube request without the permission.');
    }

    await allowButton.click();
    await page.evaluate(() => globalThis.__myTubeExtractAnswerPermissionRequest(true));

    // 허용하면 같은 검색어로 바로 검색하고, 결과가 올 때까지 목록 자리가 회색으로 채워진다.
    await expectSearchState(page, 'loading');
    await page.locator('.search-list--loading').waitFor({ timeout: 10000 });
    await expectFocused(page, searchInput, 'search input after allowing');
    await saveThemedScreenshots(page, 'popup-search-loading');

    for (let attempt = 0; attempt < 50 && searchRequests.length === 0; attempt += 1) {
      await page.waitForTimeout(100);
    }

    if (searchRequests.length !== 1 || searchRequests[0].url.searchParams.get('search_query') !== '토마토 파스타 만들기') {
      throw new Error(`Expected one search for the typed query, got ${JSON.stringify(searchRequests)}`);
    }

    if ('cookie' in searchRequests[0].headers) {
      throw new Error('Expected the search request to leave the YouTube cookies out.');
    }

    respondToSearch();

    /** 결과 줄 목록. */
    const rows = page.getByRole('list', { name: '검색 결과' }).getByRole('listitem');

    await rows.first().waitFor({ timeout: 10000 });

    if ((await rows.count()) !== 20) {
      throw new Error(`Expected 20 search results, got ${await rows.count()}`);
    }

    for (const text of ['4:07', '59만회 · 3년 전']) {
      await rows.nth(1).getByText(text, { exact: true }).waitFor({ timeout: 10000 });
    }

    await expectNoHorizontalOverflow(page);
    await saveThemedScreenshots(page, 'popup-search-results');

    /** 목록 끝의 YouTube 링크. */
    const moreLink = page.getByRole('link', { name: 'YouTube에서 더 보기' });
    /** 링크가 여는 주소와 탭. */
    const moreLinkTarget = await moreLink.evaluate((link) => ({
      query: new URL(link.href).searchParams.get('search_query'),
      page: new URL(link.href).origin + new URL(link.href).pathname,
      target: link.target,
    }));

    if (
      moreLinkTarget.page !== 'https://www.youtube.com/results' ||
      moreLinkTarget.query !== '토마토 파스타 만들기' ||
      moreLinkTarget.target !== '_blank'
    ) {
      throw new Error(`Expected the link to open the same YouTube search in a new tab, got ${JSON.stringify(moreLinkTarget)}`);
    }

    await moreLink.scrollIntoViewIfNeeded();
    // 결과를 끝까지 내려도 검색칸과 형식·품질은 위에 남는다.
    await page.getByRole('radio', { name: '1080p' }).check();
    await saveThemedScreenshots(page, 'popup-search-results-end');

    // 지우기는 검색칸만 비우고 결과는 남긴다.
    await page.getByRole('button', { name: '검색어 지우기' }).click();
    await expectFocused(page, searchInput, 'search input after clearing');
    await expectSearchState(page, 'results');

    // 무대로 돌아가면 검색 화면에서 고른 품질이 그대로이고 썸네일 버튼 설정은 꺼진 채다.
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await expectFocused(page, page.getByRole('button', { name: 'YouTube 검색' }), 'search header icon');
    await expectRadioChecked(page, '1080p');
    await expectOverlayDot(page, 'off');

    if ((await page.evaluate(() => globalThis.__myTubeExtractOverlayEnableCount ?? 0)) !== 0) {
      throw new Error('Expected the search permission to leave the thumbnail button off.');
    }
  } finally {
    await browser.close();
  }
}

/** 결과의 다운로드 버튼 → 요청·완료·다운로드 시작, 제목을 눌러 무대에 올리기, 검색칸의 영상 주소를 가짜 결과 페이지로 확인한다. */
async function verifySearchRequestFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();
  /** Browser page. */
  const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
  /** Fake API 요청 목록. */
  const requests = [];
  /** Fake API가 받은 요청 본문 목록. */
  const requestBodies = [];

  try {
    await routeMyTubeExtractApi(page, { requestBodies, requests, healthOk: true });
    await routeYoutubeThumbnails(page, { available: true });
    /** 가짜 검색 결과 페이지가 받은 요청 수. */
    let searchRequestCount = 0;

    await page.route('https://www.youtube.com/results**', (route) => {
      searchRequestCount += 1;

      return route.fulfill({
        body: fakeSearchPageHtml,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/html; charset=utf-8' },
        status: 200,
      });
    });
    await installFakeChromeApi(page, {
      currentTabTitle: '무대 영상 - YouTube',
      storedOptions: { mode: 'audio' },
      youtubePermissionGranted: true,
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'YouTube 검색' }).click();
    await page.getByRole('textbox', { name: 'YouTube 검색' }).fill('토마토 파스타 만들기');
    await page.keyboard.press('Enter');

    /** 결과 줄 목록. */
    const rows = page.getByRole('list', { name: '검색 결과' }).getByRole('listitem');

    await rows.first().waitFor({ timeout: 10000 });

    /** 두 번째 결과 줄. */
    const row = rows.nth(1);
    /** 두 번째 결과의 영상 ID. */
    const videoId = await row.getAttribute('data-video-id');
    /** 두 번째 결과의 제목. */
    const title = (await row.locator('.search-row__title').textContent()) ?? '';

    // 다운로드 버튼은 고른 형식·품질로 바로 요청하고, 가짜 서버가 바로 완료해 주므로 완료와 다운로드 시작까지 이어진다.
    await row.getByRole('button', { name: `${title}, 다운로드` }).click();
    await row.getByText('완료', { exact: true }).waitFor({ timeout: 10000 });
    await row.getByRole('button', { name: `${title}, 다운로드` }).waitFor({ timeout: 10000 });
    await saveThemedScreenshots(page, 'popup-search-requested');

    /** 가짜 API가 받은 job 생성 요청 본문. */
    const createdJobBody = requestBodies.find((body) => body.path === '/downloads');

    if (
      createdJobBody?.body.type !== 'audio' ||
      createdJobBody.body.quality !== '192' ||
      createdJobBody.body.url !== `https://www.youtube.com/watch?v=${videoId}`
    ) {
      throw new Error(`Unexpected job create body: ${JSON.stringify(createdJobBody)}`);
    }

    /** Fake Chrome downloads API가 요청한 filename. */
    const downloadFilename = await page.evaluate(() => globalThis.__myTubeExtractDownloadFilename);

    // 제목이 있으면 제목 기반 이름이고, 영상 ID로 시작하면 제목을 쓰지 못한 것이다.
    if (!downloadFilename?.endsWith('.mp3') || downloadFilename.startsWith(String(videoId))) {
      throw new Error(`Expected a title-based download filename, got ${downloadFilename}`);
    }

    await expectNoHorizontalOverflow(page);

    // 제목을 누르면 그 영상과 제목이 무대에 오른다.
    await row.locator('.search-row__title').click();
    await page.locator('figure.stage').waitFor({ timeout: 10000 });

    /** 무대 영상의 썸네일 주소. */
    const stageImage = await page.locator('figure.stage img').getAttribute('src');

    if (!stageImage?.includes(String(videoId))) {
      throw new Error(`Expected the chosen video on the stage, got ${stageImage}`);
    }

    // 검색칸에 영상 주소를 넣으면 검색하지 않고 그 영상이 무대에 오른다.
    await page.getByRole('button', { name: 'YouTube 검색' }).click();

    /** 주소를 넣기 전까지 받은 검색 요청 수. */
    const searchRequestCountBefore = searchRequestCount;

    await page.getByRole('textbox', { name: 'YouTube 검색' }).fill('https://youtu.be/abc123_DEF0');
    await page.keyboard.press('Enter');
    await page.locator('figure.stage').waitFor({ timeout: 10000 });

    if (!(await page.locator('figure.stage img').getAttribute('src'))?.includes('abc123_DEF0')) {
      throw new Error('Expected the pasted address video on the stage.');
    }

    if (searchRequestCount !== searchRequestCountBefore) {
      throw new Error('Expected the address not to be searched.');
    }

    return requestBodies;
  } finally {
    await browser.close();
  }
}

/** 검색 결과 페이지 요청에 상태별 가짜 응답을 돌려주는 route handler를 만든다. */
function createSearchRouteHandler(searchPage) {
  return async (route) => {
    searchPage.requestCount += 1;
    searchPage.queries.push(new URL(route.request().url()).searchParams.get('search_query'));

    if (searchPage.mode === 'network-failed') {
      await route.abort('failed');
      return;
    }

    /** 이번 응답의 상태·본문. */
    const response =
      searchPage.mode === 'empty'
        ? { body: fakeNoResultsPageHtml, status: 200 }
        : searchPage.mode === 'page-unreadable'
          ? { body: 'temporarily unavailable', status: 503 }
          : { body: fakeSearchPageHtml, status: 200 };

    await route.fulfill({
      ...response,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/html; charset=utf-8' },
    });
  };
}

/** 검색 화면의 결과 줄 목록. */
function searchResultRows(page) {
  return page.getByRole('list', { name: '검색 결과' }).getByRole('listitem');
}

/** 결과 없음 → 네트워크 실패 → 페이지 읽기 실패 → 다시 시도, Popup을 다시 열었을 때의 시작 화면을 가짜 결과 페이지로 확인한다. */
async function verifySearchFailureAndRestoreFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** Browser page. */
    const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
    /** 가짜 검색 결과 페이지의 현재 응답 상태와 받은 요청 수. */
    const searchPage = { mode: 'empty', queries: [], requestCount: 0 };

    await routeYoutubeThumbnails(page, { available: true });
    await page.route('https://www.youtube.com/results**', createSearchRouteHandler(searchPage));
    await installFakeChromeApi(page, {
      currentTabTitle: 'Example',
      currentTabUrl: 'https://example.com/',
      youtubePermissionGranted: true,
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    // 영상 탭도 마지막 검색도 없으면 붙여넣기 칸이 보인다.
    await page.locator('.paste-field').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'YouTube 검색' }).click();

    /** 검색칸. */
    const searchInput = page.getByRole('textbox', { name: 'YouTube 검색' });

    // 결과 없음은 실패와 다른 문구이고 다시 시도 없이 YouTube 검색만 권한다.
    await searchInput.fill('결과가 없는 검색어');
    await page.keyboard.press('Enter');
    await expectSearchState(page, 'empty');
    await page.getByRole('heading', { name: '검색 결과가 없어요' }).waitFor({ timeout: 10000 });
    await page.getByText('다른 검색어로 찾아보세요.', { exact: true }).waitFor({ timeout: 10000 });
    await expectLiveText(page, '검색 결과가 없어요. 다른 검색어로 찾아보세요.');

    if ((await page.getByRole('button', { name: '다시 시도' }).count()) !== 0) {
      throw new Error('Expected no retry button when the search has no results.');
    }

    /** YouTube에서 검색 링크가 여는 주소와 탭. */
    const youtubeSearchLink = await page.getByRole('link', { name: 'YouTube에서 검색' }).evaluate((link) => ({
      page: new URL(link.href).origin + new URL(link.href).pathname,
      query: new URL(link.href).searchParams.get('search_query'),
      target: link.target,
    }));

    if (
      youtubeSearchLink.page !== 'https://www.youtube.com/results' ||
      youtubeSearchLink.query !== '결과가 없는 검색어' ||
      youtubeSearchLink.target !== '_blank'
    ) {
      throw new Error(`Expected the link to open the same YouTube search in a new tab, got ${JSON.stringify(youtubeSearchLink)}`);
    }

    await expectNoHorizontalOverflow(page);
    await saveThemedScreenshots(page, 'popup-search-empty');

    // 네트워크 실패는 연결 안내와 다시 시도·YouTube에서 검색을 보인다.
    searchPage.mode = 'network-failed';
    await searchInput.fill('토마토 파스타 만들기');
    await page.keyboard.press('Enter');
    await expectSearchState(page, 'network-failed');
    await page.getByRole('heading', { name: '검색 결과를 가져오지 못했어요' }).waitFor({ timeout: 10000 });
    await page.getByText('인터넷 연결을 확인하고 다시 시도해 주세요.', { exact: true }).waitFor({ timeout: 10000 });
    await page.getByRole('link', { name: 'YouTube에서 검색' }).waitFor({ timeout: 10000 });
    await expectNoHorizontalOverflow(page);
    await saveThemedScreenshots(page, 'popup-search-network-failed');

    // 페이지 읽기 실패는 같은 화면에 다른 이유를 적는다.
    searchPage.mode = 'page-unreadable';
    await page.getByRole('button', { name: '다시 시도' }).click();
    await expectSearchState(page, 'page-unreadable');
    await page.getByText('잠시 후 다시 시도하거나 YouTube에서 검색해 주세요.', { exact: true }).waitFor({ timeout: 10000 });
    await saveThemedScreenshots(page, 'popup-search-page-unreadable');

    // 실패해도 주소 붙여넣기는 쓸 수 있고, 마지막 검색은 그대로 남는다.
    await searchInput.fill('https://youtu.be/abc123_DEF0');
    await page.keyboard.press('Enter');
    await page.locator('figure.stage').waitFor({ timeout: 10000 });

    if (!(await page.locator('figure.stage img').getAttribute('src'))?.includes('abc123_DEF0')) {
      throw new Error('Expected the pasted address video on the stage after a failed search.');
    }

    await page.getByRole('button', { name: 'YouTube 검색' }).click();
    await expectSearchState(page, 'page-unreadable');

    // 다시 시도는 같은 검색어로 검색해 결과를 보인다.
    searchPage.mode = 'results';
    await page.getByRole('button', { name: '다시 시도' }).click();
    await searchResultRows(page).first().waitFor({ timeout: 10000 });

    if ((await searchResultRows(page).count()) !== 20) {
      throw new Error(`Expected 20 search results after retrying, got ${await searchResultRows(page).count()}`);
    }

    // 다시 시도는 검색칸에 남은 값이 아니라 마지막으로 검색한 검색어를 쓴다.
    if (searchPage.queries.at(-1) !== '토마토 파스타 만들기') {
      throw new Error(`Expected the retry to search the last query, got ${searchPage.queries.at(-1)}`);
    }

    // Popup을 다시 열면(같은 브라우저 세션) 영상 탭이 아닐 때 마지막 검색 결과가 바로 보이고 다시 검색하지 않는다.
    /** 다시 열기 전까지 받은 검색 요청 수. */
    const requestCountBeforeReopen = searchPage.requestCount;

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expectSearchState(page, 'results');
    await searchResultRows(page).first().waitFor({ timeout: 10000 });

    if ((await searchInput.inputValue()) !== '토마토 파스타 만들기') {
      throw new Error(`Expected the last query in the search box, got ${await searchInput.inputValue()}`);
    }

    if (searchPage.requestCount !== requestCountBeforeReopen) {
      throw new Error('Expected reopening not to search again.');
    }

    await saveThemedScreenshots(page, 'popup-search-reopened');

    // YouTube 영상 탭에서 다시 열면 그 영상이 무대에 보이고, 돋보기를 누르면 마지막 검색 결과가 보인다.
    await page.evaluate(() => sessionStorage.setItem('__myTubeExtractCurrentTabUrl', 'https://www.youtube.com/watch?v=tabVID00001'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('figure.stage').waitFor({ timeout: 10000 });

    if (!(await page.locator('figure.stage img').getAttribute('src'))?.includes('tabVID00001')) {
      throw new Error('Expected the YouTube tab video on the stage.');
    }

    await page.getByRole('button', { name: 'YouTube 검색' }).click();
    await expectSearchState(page, 'results');
    await searchResultRows(page).first().waitFor({ timeout: 10000 });
  } finally {
    await browser.close();
  }
}

/** 권한 창 때문에 Popup이 닫혔다 다시 열리면 같은 검색어로 이어서 검색하는지 확인한다. */
async function verifySearchPermissionResumeFlow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** Browser page. */
    const page = await browser.newPage({ viewport: { width: 360, height: 600 } });
    /** 가짜 검색 결과 페이지의 현재 응답 상태와 받은 요청 수. */
    const searchPage = { mode: 'results', queries: [], requestCount: 0 };
    await routeYoutubeThumbnails(page, { available: true });
    await page.route('https://www.youtube.com/results**', createSearchRouteHandler(searchPage));
    await installFakeChromeApi(page, {
      currentTabTitle: 'Example',
      currentTabUrl: 'https://example.com/',
      holdPermissionRequest: true,
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'YouTube 검색' }).click();
    await page.getByRole('textbox', { name: 'YouTube 검색' }).fill('토마토 파스타 만들기');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '허용하고 검색' }).click();

    // 권한 창이 뜨면 Popup이 닫힌다. 사용자가 그 창에서 허용했다고 보고 Popup을 다시 연다.
    await page.evaluate(() => sessionStorage.setItem('__myTubeExtractPermission', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expectSearchState(page, 'results');
    await searchResultRows(page).first().waitFor({ timeout: 10000 });

    if (searchPage.queries.length !== 1 || searchPage.queries[0] !== '토마토 파스타 만들기') {
      throw new Error(`Expected the stored query to be searched once, got ${JSON.stringify(searchPage.queries)}`);
    }

    if ((await page.getByRole('textbox', { name: 'YouTube 검색' }).inputValue()) !== '토마토 파스타 만들기') {
      throw new Error('Expected the stored query in the search box.');
    }
  } finally {
    await browser.close();
  }
}

/** 200% 확대에서 결과 없음과 실패 화면의 조작이 가려지거나 잘리지 않는지 확인한다. */
async function verifySearchNoticeZoom200Flow(origin) {
  /** Browser instance. */
  const browser = await chromium.launch();

  try {
    /** 200% 확대 Popup page. */
    const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 360, height: 300 } });
    /** 가짜 검색 결과 페이지의 현재 응답 상태와 받은 요청 수. */
    const searchPage = { mode: 'empty', queries: [], requestCount: 0 };

    await routeYoutubeThumbnails(page, { available: true });
    await page.route('https://www.youtube.com/results**', createSearchRouteHandler(searchPage));
    await installFakeChromeApi(page, {
      currentTabTitle: 'Example',
      currentTabUrl: 'https://example.com/',
      youtubePermissionGranted: true,
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'YouTube 검색' }).click();

    /** 검색칸. */
    const searchInput = page.getByRole('textbox', { name: 'YouTube 검색' });

    for (const [mode, state] of [['empty', 'empty'], ['network-failed', 'network-failed'], ['page-unreadable', 'page-unreadable']]) {
      searchPage.mode = mode;
      await searchInput.fill(`확대 검사 ${mode}`);
      await page.keyboard.press('Enter');
      await expectSearchState(page, state);
      await expectControlsReachable(page, `search ${state}`);
      await saveScreenshot(page, `popup-zoom200-search-${state}-light.png`);
    }

    // 확대한 채로 다시 시도해도 결과 목록의 조작이 가려지지 않는다.
    searchPage.mode = 'results';
    await page.getByRole('button', { name: '다시 시도' }).click();
    await searchResultRows(page).first().waitFor({ timeout: 10000 });
    await expectControlsReachable(page, 'search results');
  } finally {
    await browser.close();
  }
}

/** 검색 화면의 상태를 기다린다. */
async function expectSearchState(page, expectedState) {
  await page.locator(`main[data-view="search"][data-search="${expectedState}"]`).waitFor({ timeout: 10000 });
}

/** 같은 화면을 라이트·다크로 남기고 원래 테마로 되돌린다. */
async function saveThemedScreenshots(page, name) {
  await saveScreenshot(page, `${name}-light.png`);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await saveScreenshot(page, `${name}-dark.png`);
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
}

/** 설정 화면의 테마 세 칸과 썸네일 버튼 권한 켜기·끄기·거부 흐름, 헤더 점을 확인한다. */
async function verifySettingsFlow(origin) {
  /** Browser instance. context는 시스템 테마가 다크로 풀리는지 보려고 OS 색 구성을 다크로 둔다. */
  const browser = await chromium.launch();

  try {
    /** 테마 저장소를 다시 연 Popup과 공유하는 context. */
    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 360, height: 600 } });
    /** 권한을 아직 켜지 않은 page. */
    const page = await context.newPage();

    await routeYoutubeThumbnails(page, { available: true });
    await installFakeChromeApi(page, {
      currentTabTitle: '무대 영상 - YouTube',
      holdPermissionRequest: true,
      storedOptions: {},
    });
    await page.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });

    // 아직 켜지 않았으면 격자 아이콘에 빨간 점이 붙는다.
    /** 격자 아이콘. */
    const offButton = page.getByRole('button', { name: '썸네일 버튼 설정, 꺼짐' });

    await offButton.waitFor({ timeout: 10000 });
    await expectOverlayDot(page, 'off');
    await offButton.click();
    await page.getByRole('heading', { name: '설정' }).waitFor({ timeout: 10000 });
    await expectFocused(page, page.getByRole('button', { name: '뒤로' }), 'settings back button');
    await page.getByText('저작권과 플랫폼 정책을 지켜 사용하세요.').waitFor({ timeout: 10000 });
    await page.getByText('완료 파일은 7일 뒤 만료돼요.').waitFor({ timeout: 10000 });

    // 테마 세 칸: 고른 칸만 눌림 상태이고, 기존 저장 키에 남으며, 시스템은 OS 색 구성을 따른다.
    // 처음에는 저장값 없이 시스템 테마가 기본 선택이다.
    await expectThemeChoice(page, '시스템 테마', null, 'dark');
    await page.getByRole('button', { name: '라이트 테마' }).click();
    await expectThemeChoice(page, '라이트 테마', 'light', 'light');
    await saveScreenshot(page, 'popup-settings-off-light.png');
    await page.getByRole('button', { name: '다크 테마' }).click();
    await expectThemeChoice(page, '다크 테마', 'dark', 'dark');
    await page.getByRole('button', { name: '시스템 테마' }).click();
    await expectThemeChoice(page, '시스템 테마', 'system', 'dark');
    await page.getByRole('button', { name: '라이트 테마' }).click();
    await expectNoHorizontalOverflow(page);

    // 스위치를 켜면 Chrome 권한 창이 뜨고, 답할 때까지 스위치 자리에 회전 아이콘이 보인다.
    /** 썸네일 버튼 스위치. */
    const overlaySwitch = page.getByRole('switch', { name: '썸네일 버튼' });

    await expectSwitchChecked(overlaySwitch, false);
    await overlaySwitch.click();
    await page.getByRole('img', { name: '권한 요청 중' }).waitFor({ timeout: 10000 });
    await saveScreenshot(page, 'popup-settings-requesting-light.png');
    await page.evaluate(() => globalThis.__myTubeExtractAnswerPermissionRequest(true));
    await expectSwitchChecked(overlaySwitch, true);

    if ((await page.evaluate(() => globalThis.__myTubeExtractOverlayEnableCount ?? 0)) !== 1) {
      throw new Error('Expected the popup to ask Background to enable the overlay once.');
    }

    await saveScreenshot(page, 'popup-settings-on-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-settings-on-dark.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

    // 뒤로 가면 무대로 돌아오고, 격자 아이콘이 초록 점과 켜짐 이름을 갖고 포커스를 돌려받는다.
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('figure.stage').waitFor({ timeout: 10000 });
    await expectFocused(page, page.getByRole('button', { name: '썸네일 버튼 설정, 켜짐' }), 'thumbnail button header icon');
    await expectOverlayDot(page, 'on');
    await saveScreenshot(page, 'popup-header-on-light.png');

    // 설정 아이콘으로도 같은 화면이 열린다. 스위치를 꺼도 YouTube 권한은 해제하지 않는다.
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByRole('heading', { name: '설정' }).waitFor({ timeout: 10000 });
    await overlaySwitch.click();
    await expectSwitchChecked(overlaySwitch, false);

    /** 끄기 뒤 권한 상태. */
    const permissionAfterTurnOff = await page.evaluate(() => ({
      count: globalThis.__myTubeExtractYoutubePermissionRemoveCount ?? 0,
      granted: globalThis.__myTubeExtractYoutubePermissionGranted,
    }));

    if (permissionAfterTurnOff.count !== 0 || permissionAfterTurnOff.granted !== true) {
      throw new Error(`Expected the switch to keep the YouTube permission: ${JSON.stringify(permissionAfterTurnOff)}`);
    }

    await page.getByRole('button', { name: '뒤로' }).click();
    await expectFocused(page, page.getByRole('button', { name: '설정', exact: true }), 'settings header icon');
    await expectOverlayDot(page, 'off');

    // 권한 창에서 거부하면 crimson 행과 이유 한 줄, 권한 다시 요청 버튼이 보이고 헤더 점이 crimson이 된다.
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await overlaySwitch.click();
    await page.evaluate(() => globalThis.__myTubeExtractAnswerPermissionRequest(false));
    await expectAlertText(page, '권한이 거부되어 표시하지 않아요. 권한을 다시 요청해 보세요.');
    await page.getByRole('button', { name: '권한 다시 요청' }).waitFor({ timeout: 10000 });
    await expectNoHorizontalOverflow(page);
    await saveScreenshot(page, 'popup-settings-denied-light.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await saveScreenshot(page, 'popup-settings-denied-dark.png');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.getByRole('button', { name: '썸네일 버튼 설정, 권한 거부됨' }).waitFor({ timeout: 10000 });
    await expectOverlayDot(page, 'problem');

    // 권한 다시 요청을 허용하면 스위치가 켜진 상태로 돌아온다.
    await page.getByRole('button', { name: '썸네일 버튼 설정, 권한 거부됨' }).click();
    await page.getByRole('button', { name: '권한 다시 요청' }).click();
    await page.evaluate(() => globalThis.__myTubeExtractAnswerPermissionRequest(true));
    await expectSwitchChecked(overlaySwitch, true);

    // 이미 켜 둔 사용자는 다시 연 Popup에서 바로 초록 점을 본다. 테마 선택도 유지된다.
    /** 권한이 켜진 채로 다시 연 page. 테마 저장소를 공유하도록 같은 context에서 연다. */
    const reopenedPage = await context.newPage();

    await routeYoutubeThumbnails(reopenedPage, { available: true });
    await installFakeChromeApi(reopenedPage, { storedOptions: {}, youtubePermissionGranted: true });
    await reopenedPage.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await reopenedPage.getByRole('button', { name: '썸네일 버튼 설정, 켜짐' }).waitFor({ timeout: 10000 });
    await expectOverlayDot(reopenedPage, 'on');

    if ((await reopenedPage.evaluate(() => document.documentElement.dataset.theme)) !== 'light') {
      throw new Error('Expected the reopened popup to keep the light theme preference.');
    }

    // 권한은 있지만 썸네일 버튼 설정을 꺼 둔 사용자는 꺼진 상태로 보이고, 권한은 그대로 남는다.
    /** 권한은 남아 있고 설정만 꺼 둔 채로 연 page. */
    const settingOffPage = await context.newPage();

    await routeYoutubeThumbnails(settingOffPage, { available: true });
    await installFakeChromeApi(settingOffPage, {
      storedOptions: { youtubeOverlayEnabled: false },
      youtubePermissionGranted: true,
    });
    await settingOffPage.goto(`${origin}/popup.html`, { timeout: 10000, waitUntil: 'domcontentloaded' });
    await settingOffPage.getByRole('button', { name: '썸네일 버튼 설정, 꺼짐' }).waitFor({ timeout: 10000 });
    await expectOverlayDot(settingOffPage, 'off');

    if (!(await settingOffPage.evaluate(() => globalThis.__myTubeExtractYoutubePermissionGranted))) {
      throw new Error('Expected the YouTube permission to stay while the thumbnail button setting is off.');
    }
  } finally {
    await browser.close();
  }
}

/** 헤더 격자 아이콘의 권한 점 상태를 확인한다. */
async function expectOverlayDot(page, expectedIndicator) {
  await page.waitForFunction(
    (indicator) => document.querySelector(`.popup-header [data-overlay] .overlay-dot--${indicator}`) !== null,
    expectedIndicator,
    { timeout: 10000 },
  );
}

/** 테마 세 칸 중 고른 칸만 눌림 상태이고, 저장 값과 실제 적용 테마가 맞는지 확인한다. */
async function expectThemeChoice(page, pressedName, storedPreference, appliedTheme) {
  await page.getByRole('button', { name: pressedName, pressed: true }).waitFor({ timeout: 10000 });

  /** 눌림 칸 수, 저장 값, 적용 테마. */
  const state = await page.evaluate(() => ({
    applied: document.documentElement.dataset.theme,
    pressedCount: document.querySelectorAll('.theme-segments__option[aria-pressed="true"]').length,
    stored: window.localStorage.getItem('mytube-extract-popup-theme-preference'),
  }));

  if (state.pressedCount !== 1 || state.stored !== storedPreference || state.applied !== appliedTheme) {
    throw new Error(`Unexpected theme state for ${pressedName}: ${JSON.stringify(state)}`);
  }
}

/** 스위치의 켜짐 상태를 확인한다. 권한 요청 중에는 스위치가 회전 아이콘으로 바뀌었다가 다시 그려지므로 locator로 다시 찾는다. */
async function expectSwitchChecked(locator, expectedChecked) {
  /** 기다릴 마감 시각. */
  const deadline = Date.now() + 10000;

  while (Date.now() < deadline) {
    if ((await locator.count()) === 1 && (await locator.getAttribute('aria-checked')) === String(expectedChecked)) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`Expected the switch to be ${expectedChecked ? 'on' : 'off'}.`);
}

/** 지정한 control에 포커스가 있는지 확인한다. */
async function expectFocused(page, locator, description) {
  await locator.waitFor({ timeout: 10000 });

  if (!(await locator.evaluate((element) => element === document.activeElement))) {
    throw new Error(`Expected focus on ${description}.`);
  }
}

/** 빈 붙여넣기 칸의 단축키 키캡이 보이는지 확인한다. 키캡은 장식이라 접근성 트리에서 숨어 있어야 한다. */
async function expectPasteKeycaps(page, expectedVisible) {
  /** 키캡 묶음. */
  const keycaps = page.locator('.paste-field__keys');

  if (!expectedVisible) {
    if ((await keycaps.count()) !== 0) {
      throw new Error('Expected the paste shortcut keycaps to hide once the field has input.');
    }

    return;
  }

  await keycaps.waitFor({ timeout: 10000 });

  /** 키캡에 적힌 키 이름. */
  const keys = await keycaps.locator('kbd').allTextContents();

  if (keys.length !== 2 || keys[1] !== 'V' || !['⌘', 'Ctrl'].includes(keys[0])) {
    throw new Error(`Unexpected paste shortcut keycaps: ${keys.join(' ')}`);
  }

  if ((await keycaps.getAttribute('aria-hidden')) !== 'true') {
    throw new Error('Expected the paste shortcut keycaps to be hidden from assistive technology.');
  }
}

/** 스크린샷 폴더가 지정됐을 때만 현재 Popup을 캡처한다. */
async function saveScreenshot(page, fileName) {
  if (!screenshotDirectory) {
    return;
  }

  fs.mkdirSync(screenshotDirectory, { recursive: true });
  // 덮개 페이드인이 끝난 모습을 남긴다.
  await page.waitForTimeout(400);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ fullPage: true, path: path.join(screenshotDirectory, fileName) });
}

/** 같은 fake API 요청이 기대 횟수만큼 들어올 때까지 기다린다. */
async function waitForRequestCount(requests, requestLine, expectedCount) {
  /** 기다릴 마감 시각. */
  const deadline = Date.now() + 10000;

  while (requests.filter((line) => line === requestLine).length < expectedCount) {
    if (Date.now() > deadline) {
      throw new Error(`Expected ${expectedCount} x ${requestLine}, got ${JSON.stringify(requests)}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** 무대 아래 오류 줄(alert)이 기대 문장이 될 때까지 기다린다. */
async function expectAlertText(page, expectedText) {
  await page.locator('.stage-problem[role="alert"]', { hasText: expectedText }).waitFor({ timeout: 10000 });
}

/** 진행 단계 live region 문장이 기대값이 될 때까지 기다린다. */
async function expectLiveText(page, expectedText) {
  await page.locator('p.visually-hidden[role="status"]', { hasText: expectedText }).waitFor({ state: 'attached', timeout: 10000 });
}

/** 형식·품질 radio가 모두 잠겼는지(또는 풀렸는지) 확인한다. */
async function expectRadiosDisabled(page, expectedDisabled) {
  /** radio별 disabled 여부. */
  const states = await page.locator('input[type="radio"]').evaluateAll((inputs) => inputs.map((input) => input.disabled));

  if (states.length === 0 || states.some((disabled) => disabled !== expectedDisabled)) {
    throw new Error(`Expected radios disabled=${expectedDisabled}, got ${JSON.stringify(states)}`);
  }
}

/** 이름이 주어진 추출 버튼의 disabled 상태를 확인한다. */
async function expectDownloadButtonState(page, name, expectedDisabled) {
  /** 버튼 disabled 여부. */
  // 최근 요청 썸네일 이름(`제목, 대기 중`)과 겹치지 않게 이름 전체로 찾는다.
  const disabled = await page.getByRole('button', { exact: true, name }).evaluate((button) => button.disabled);

  if (disabled !== expectedDisabled) {
    throw new Error(`Expected "${name}" button disabled=${expectedDisabled}, got ${disabled}`);
  }
}

/** Production API 요청을 browser smoke 안에서 fake 응답으로 처리한다. */
async function routeMyTubeExtractApi(
  page,
  { createRejectMessage = null, createdJobTitle = null, healthDelayMs = 0, requestBodies = [], requests, healthOk },
) {
  await page.route(`${expectedApiOrigin}/**`, async (route) => {
    /** 가로챈 production API 요청. */
    const request = route.request();
    /** 가로챈 production API 요청 URL. */
    const requestUrl = new URL(request.url());

    requests.push(`${request.method()} ${requestUrl.pathname}${requestUrl.search}`);

    if (requestUrl.pathname === '/health') {
      // 서버 확인 단계를 화면에서 붙잡을 수 있게 health 응답을 늦출 수 있다.
      if (healthDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, healthDelayMs));
      }

      await route.fulfill({
        status: healthOk ? 200 : 503,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ok: healthOk }),
      });
      return;
    }

    // 캐시된 asset이 있어 즉시 완료되는 시나리오를 흉내 내, smoke test가 실제 폴링 간격을 기다리지 않게 한다.
    if (request.method() === 'POST' && requestUrl.pathname === '/downloads') {
      /** job 생성 요청 본문. */
      const body = request.postDataJSON();

      requestBodies.push({ body, path: requestUrl.pathname });

      // 서버가 요청을 거부하는 경우는 안내 메시지와 함께 400을 돌려준다.
      if (createRejectMessage) {
        await route.fulfill({
          status: 400,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ message: createRejectMessage }),
        });
        return;
      }

      await route.fulfill({
        status: 201,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          createdAt: new Date().toISOString(),
          displayStatus: 'completed',
          downloadUrl: '/downloads/job-1/file',
          errorCode: null,
          jobId: 'job-1',
          message: '추출이 완료되었습니다.',
          progress: 100,
          quality: body.quality,
          retentionDays: 7,
          sourceUrl: body.url,
          status: 'completed',
          title: createdJobTitle,
          type: body.type,
        }),
      });
      return;
    }

    if (requestUrl.pathname === '/downloads/job-1/file') {
      await route.fulfill({
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Disposition': 'attachment; filename="browser-smoke.mp3"',
          'Content-Type': 'audio/mpeg',
        },
        body: 'browser smoke audio',
      });
      return;
    }

    await route.fulfill({
      status: 404,
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
      body: 'not found',
    });
  });
}

/** Page에 extension popup용 fake Chrome API를 주입한다. Background 없이 실행되는 bare page이므로
 * download job 제출 메시지도 여기서 Background의 assertServerAvailable → job 생성 → 저장을
 * 직접 흉내 낸다. */
async function installFakeChromeApi(page, options) {
  await page.addInitScript((chromeOptions) => {
    /** 최근 job 목록을 저장하는 storage key. entrypoints/popup/dev-preview-chrome-api.ts, src/adapters/chrome/download-job-storage.ts와 동일한 key를 사용한다. */
    const RECENT_DOWNLOAD_JOBS_STORAGE_KEY = 'recentDownloadJobs';
    /** 이전 버전에서 사용하던 단일 job storage key. */
    const LATEST_DOWNLOAD_JOB_STORAGE_KEY = 'latestDownloadJob';
    /** 등록된 storage.onChanged listener 목록. */
    const storageChangeListeners = [];

    globalThis.__myTubeExtractStoredOptions = chromeOptions.storedOptions;
    globalThis.__myTubeExtractDownloadUrl = null;
    globalThis.__myTubeExtractDownloadFilename = null;
    // 같은 탭에서 페이지를 다시 읽으면 Popup을 다시 연 것과 같다. 세션 저장소와 권한은 sessionStorage로 이어진다.
    /** 이전에 남은 권한 상태. */
    const storedPermission = sessionStorage.getItem('__myTubeExtractPermission');

    globalThis.__myTubeExtractYoutubePermissionGranted =
      storedPermission === null ? (chromeOptions.youtubePermissionGranted ?? false) : storedPermission === '1';
    globalThis.__myTubeExtractCurrentTabUrl =
      sessionStorage.getItem('__myTubeExtractCurrentTabUrl') ??
      chromeOptions.currentTabUrl ??
      'https://www.youtube.com/watch?v=abc123_DEF0';
    globalThis.__myTubeExtractCurrentTabTitle = chromeOptions.currentTabTitle ?? 'YouTube';

    /** storage 값을 쓰고 onChanged listener에게 알린다. */
    function setStorageItems(items) {
      globalThis.__myTubeExtractStoredOptions = {
        ...globalThis.__myTubeExtractStoredOptions,
        ...items,
      };

      /** 이번 변경으로 생긴 storage.onChanged 변경 내역. */
      const changes = {};

      Object.keys(items).forEach((key) => {
        changes[key] = { newValue: items[key] };
      });

      storageChangeListeners.forEach((listener) => listener(changes, 'local'));
    }

    /** Background의 job 제출 handler를 흉내 낸다: 서버 확인 → job 생성 → 저장 → 완료 시 자동 다운로드. */
    async function handleDownloadJobSubmit(request) {
      try {
        /** health check 응답. */
        const healthResponse = await fetch(`${request.apiBaseUrl}/health`);

        if (!healthResponse.ok) {
          return { failure: 'unreachable', message: '서버에 연결할 수 없어요.', ok: false };
        }

        /** health check payload. */
        const healthPayload = await healthResponse.json();

        if (healthPayload?.ok !== true) {
          return { failure: 'unreachable', message: '서버에 연결할 수 없어요.', ok: false };
        }
      } catch {
        return { failure: 'unreachable', message: '서버에 연결할 수 없어요.', ok: false };
      }

      try {
        /** job 생성 응답. */
        const createResponse = await fetch(`${request.apiBaseUrl}/downloads`, {
          body: JSON.stringify({
            quality: request.quality,
            type: request.mode,
            url: request.sourceUrl,
          }),
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        });

        if (!createResponse.ok) {
          /** 거부 응답의 서버 안내 메시지. */
          const rejectPayload = await createResponse.json().catch(() => null);

          return {
            failure: 'rejected',
            message: rejectPayload?.message ?? '서버가 요청을 처리하지 못했어요.',
            ok: false,
          };
        }

        /** 생성된 job. */
        const rawJob = await createResponse.json();
        /** 절대 다운로드 URL로 resolve한 job. */
        const job = {
          ...rawJob,
          downloadUrl: rawJob.downloadUrl ? `${request.apiBaseUrl}${rawJob.downloadUrl}` : null,
        };

        /** 기존에 저장된 최근 job 목록. */
        const recentJobs =
          globalThis.__myTubeExtractStoredOptions[RECENT_DOWNLOAD_JOBS_STORAGE_KEY] ?? [];

        setStorageItems({
          [LATEST_DOWNLOAD_JOB_STORAGE_KEY]: job,
          [RECENT_DOWNLOAD_JOBS_STORAGE_KEY]: [job, ...recentJobs],
        });

        if (job.status === 'completed' && job.downloadUrl) {
          await new Promise((resolve) => {
            globalThis.chrome.downloads.download(
              request.localFilename
                ? { filename: request.localFilename, url: job.downloadUrl }
                : { url: job.downloadUrl },
              resolve,
            );
          });
        }

        return { job, ok: true };
      } catch {
        return { failure: 'unreachable', message: '서버에 연결할 수 없어요.', ok: false };
      }
    }

    globalThis.chrome = {
      runtime: {
        lastError: null,
        sendMessage(message, callback) {
          if (message?.type === 'download-job-submit') {
            handleDownloadJobSubmit(message).then(callback);
            return;
          }

          if (message?.type === 'youtube-overlay-enable') {
            globalThis.__myTubeExtractOverlayEnableCount =
              (globalThis.__myTubeExtractOverlayEnableCount ?? 0) + 1;
          }

          callback({ ok: true });
        },
      },
      storage: {
        local: {
          get(_keys, callback) {
            callback(globalThis.__myTubeExtractStoredOptions);
          },
          set(items, callback) {
            setStorageItems(items);
            callback();
          },
          remove(key, callback) {
            delete globalThis.__myTubeExtractStoredOptions[key];
            callback();
          },
        },
        session: {
          get(key, callback) {
            /** 브라우저 세션 동안 남은 값. */
            const stored = JSON.parse(sessionStorage.getItem('__myTubeExtractSessionStorage') ?? '{}');

            callback({ [key]: stored[key] });
          },
          set(items, callback) {
            /** 브라우저 세션 동안 남은 값. */
            const stored = JSON.parse(sessionStorage.getItem('__myTubeExtractSessionStorage') ?? '{}');

            sessionStorage.setItem('__myTubeExtractSessionStorage', JSON.stringify({ ...stored, ...items }));
            callback();
          },
        },
        onChanged: {
          addListener(listener) {
            storageChangeListeners.push(listener);
          },
          removeListener(listener) {
            /** 제거할 listener의 index. */
            const index = storageChangeListeners.indexOf(listener);

            if (index !== -1) {
              storageChangeListeners.splice(index, 1);
            }
          },
        },
      },
      downloads: {
        async download(downloadOptions, callback) {
          globalThis.__myTubeExtractDownloadUrl = downloadOptions.url;
          globalThis.__myTubeExtractDownloadFilename = downloadOptions.filename ?? null;
          await fetch(downloadOptions.url);
          callback(1);
        },
      },
      tabs: {
        query(_queryInfo, callback) {
          callback([
            {
              active: true,
              id: 1,
              title: globalThis.__myTubeExtractCurrentTabTitle,
              url: globalThis.__myTubeExtractCurrentTabUrl,
            },
          ]);
        },
      },
      permissions: {
        contains(_permissions, callback) {
          callback(globalThis.__myTubeExtractYoutubePermissionGranted);
        },
        request(_permissions, callback) {
          /** 사용자가 Chrome 권한 창에서 고른 답을 반영한다. */
          function answer(granted) {
            globalThis.__myTubeExtractYoutubePermissionGranted = granted;
            sessionStorage.setItem('__myTubeExtractPermission', granted ? '1' : '0');
            callback(granted);
          }

          // 검사가 권한 창이 떠 있는 동안의 화면을 보려면 답을 붙잡아 두고 나중에 답한다.
          if (chromeOptions.holdPermissionRequest) {
            globalThis.__myTubeExtractAnswerPermissionRequest = answer;
            return;
          }

          answer(true);
        },
        remove(_permissions, callback) {
          globalThis.__myTubeExtractYoutubePermissionRemoveCount =
            (globalThis.__myTubeExtractYoutubePermissionRemoveCount ?? 0) + 1;
          globalThis.__myTubeExtractYoutubePermissionGranted = false;
          callback(true);
        },
      },
    };
  }, options);
}

/** YouTube 썸네일 요청을 가짜 이미지 또는 실패로 처리한다. */
async function routeYoutubeThumbnails(page, { available }) {
  await page.route('https://i.ytimg.com/**', async (route) => {
    if (!available) {
      await route.abort('failed');
      return;
    }

    await route.fulfill({
      body: fakeThumbnailPng,
      headers: { 'Content-Type': 'image/png' },
      status: 200,
    });
  });
}

/** 입력칸 밖(document)에서 글자를 붙여넣은 것처럼 paste event를 보낸다. */
async function dispatchDocumentPaste(page, text) {
  await page.evaluate((pastedText) => {
    /** 붙여넣을 clipboard 내용. */
    const clipboardData = new DataTransfer();

    clipboardData.setData('text/plain', pastedText);
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
    );
  }, text);
}

/** 이름이 같은 radio가 선택돼 있는지 확인한다. */
async function expectRadioChecked(page, name) {
  if (!(await page.getByRole('radio', { name }).isChecked())) {
    throw new Error(`Expected radio "${name}" to be checked.`);
  }
}

/** 360px 폭에서 가로로 넘치는 내용이 없는지 확인한다. */
async function expectNoHorizontalOverflow(page) {
  /** 문서 폭과 viewport 폭. */
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));

  if (widths.scrollWidth > widths.viewportWidth) {
    throw new Error(`Expected no horizontal overflow, got ${JSON.stringify(widths)}`);
  }
}

/** load unpacked extension ID를 Chrome profile에서 읽는다. */
async function readLoadedExtensionId(userDataDir, outputRoot) {
  /** Secure Preferences 경로. */
  const securePreferencesPath = path.join(userDataDir, 'Default', 'Secure Preferences');

  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (fs.existsSync(securePreferencesPath)) {
      /** Chrome secure preferences. */
      const preferences = JSON.parse(fs.readFileSync(securePreferencesPath, 'utf8'));
      /** Extension settings. */
      const settings = preferences.extensions?.settings ?? {};
      /** MyTube Extract extension entry. */
      const extensionEntry = Object.entries(settings).find(
        ([, value]) => value.path === outputRoot,
      );

      if (extensionEntry) {
        return extensionEntry[0];
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error('Could not find loaded extension ID.');
}

/** smoke mode에 맞는 output 누락 메시지를 만든다. */
function createMissingOutputMessage(mode, outputRoot) {
  if (mode === 'dev') {
    return `WXT dev output is missing at ${outputRoot}. Run \`pnpm dev\` first and wait for the readiness message.`;
  }

  return `WXT build output is missing at ${outputRoot}. Run \`pnpm --filter chrome-extension run build\` first.`;
}

/** Browser context를 timeout과 함께 닫는다. */
async function closeBrowserContext(context) {
  await Promise.race([
    context.close(),
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Timed out while closing browser context.')), 10000);
    }),
  ]);
}

/** Status text가 기대값이 될 때까지 기다린다. */
async function expectStatusText(page, expectedText) {
  await page.getByText(expectedText, { exact: true }).waitFor({ timeout: 10000 });
}

/** Download button disabled 상태를 확인한다. */
async function expectDownloadButtonDisabled(page, expectedDisabled) {
  /** Download button disabled 여부. */
  const disabled = await page
    .getByRole('button', { name: '추출 시작' })
    .evaluate((button) => button.disabled);

  if (disabled !== expectedDisabled) {
    throw new Error(`Expected download button disabled=${expectedDisabled}, got ${disabled}`);
  }
}

/** 360x600 popup viewport에서 주요 다운로드 버튼이 바로 보이는지 확인한다. */
async function expectDownloadButtonVisibleInViewport(page) {
  /** Download button 위치와 viewport 크기. */
  const metrics = await page.getByRole('button', { name: '추출 시작' }).evaluate((button) => {
    /** Download button viewport 기준 rect. */
    const rect = button.getBoundingClientRect();

    return {
      bottom: rect.bottom,
      innerHeight: window.innerHeight,
      top: rect.top,
    };
  });

  if (metrics.top < 0 || metrics.bottom > metrics.innerHeight - 12) {
    throw new Error(
      `Expected download button within 360x600 popup viewport, got top=${metrics.top}, bottom=${metrics.bottom}, innerHeight=${metrics.innerHeight}`,
    );
  }
}

/** WXT output static server를 만든다. */
function createStaticServer(rootDirectory) {
  /** Static server. */
  const server = http.createServer((request, response) => {
    /** 요청 path. */
    const requestPath = request.url === '/' ? '/popup.html' : request.url ?? '/popup.html';
    /** 정적 파일 경로. */
    const filePath = path.join(rootDirectory, decodeURIComponent(requestPath.split('?')[0]));

    if (!filePath.startsWith(rootDirectory) || !fs.existsSync(filePath)) {
      response.statusCode = 404;
      response.end('not found');
      return;
    }

    response.setHeader('Content-Type', getContentType(filePath));
    response.end(fs.readFileSync(filePath));
  });

  return listen(server);
}

/** Static file content type을 반환한다. */
function getContentType(filePath) {
  /** 정적 파일 확장자. */
  const extension = path.extname(filePath);

  if (extension === '.html') {
    return 'text/html; charset=utf-8';
  }

  if (extension === '.js') {
    return 'text/javascript; charset=utf-8';
  }

  if (extension === '.css') {
    return 'text/css; charset=utf-8';
  }

  if (extension === '.png') {
    return 'image/png';
  }

  return 'application/octet-stream';
}

/** HTTP server를 임의 port로 연다. */
function listen(server, extra = {}) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      /** Server address. */
      const address = server.address();

      if (!address || typeof address === 'string') {
        throw new Error('Could not determine server address.');
      }

      resolve({
        ...extra,
        origin: `http://127.0.0.1:${address.port}`,
        close() {
          return new Promise((closeResolve, closeReject) => {
            server.close((error) => {
              if (error) {
                closeReject(error);
                return;
              }

              closeResolve();
            });
          });
        },
      });
    });
  });
}
