import { describe, expect, it, vi } from 'vitest';
import { createYoutubeOverlayAdapter } from '../../src/adapters/chrome/youtube-overlay';
import { YOUTUBE_OVERLAY_SETTING_STORAGE_KEY } from '../../src/adapters/chrome/youtube-overlay-setting';
import { createYoutubeOverlayInjector } from '../../src/features/youtube-overlay/youtube-overlay-injection';

/** YouTube 일반 영상 탭 주소. */
const YOUTUBE_WATCH_URL = 'https://www.youtube.com/watch?v=abc123_DEF0';

describe('YouTube overlay injection', () => {
  it('injects the overlay on YouTube navigation while the setting is on and the permission is granted', async () => {
    /** 테스트 환경. */
    const { injectScript, injector } = createInjectionEnvironment({ permissionGranted: true, storedSetting: true });

    await injector.injectTabIfEnabled(7, YOUTUBE_WATCH_URL);

    expect(injectScript).toHaveBeenCalledWith(7);
  });

  it('stops injecting into YouTube tabs after the thumbnail button is turned off, while the permission stays', async () => {
    /** 테스트 환경. */
    const { adapter, injectScript, injector } = createInjectionEnvironment({ permissionGranted: true, storedSetting: true });

    await adapter.disable();
    await injector.injectTabIfEnabled(7, YOUTUBE_WATCH_URL);
    await injector.injectActiveYoutubeTabs();

    expect(injectScript).not.toHaveBeenCalled();
  });

  it('does not inject anywhere when the permission is granted but the setting is off', async () => {
    /** 테스트 환경. */
    const { injectScript, injector } = createInjectionEnvironment({ permissionGranted: true, storedSetting: false });

    // 시작할 때, 탭을 옮길 때, 활성 탭에 주입할 때 모두 같다.
    await injector.injectActiveYoutubeTabs();
    await injector.injectTabIfEnabled(7, YOUTUBE_WATCH_URL);
    await expect(injector.injectActiveYoutubeTabsOrThrow()).rejects.toThrow();

    expect(injectScript).not.toHaveBeenCalled();
  });

  it('keeps injecting after an update for an install that turned the thumbnail button on before the setting existed', async () => {
    /** 설정값이 없는 기존 설치. */
    const { injectScript, injector } = createInjectionEnvironment({ permissionGranted: true });

    await injector.injectTabIfEnabled(7, YOUTUBE_WATCH_URL);

    expect(injectScript).toHaveBeenCalledWith(7);
  });

  it('does not inject when only the search permission was granted', async () => {
    /** 설정값이 없고 권한도 없던 설치. */
    const { adapter, injectScript, injector } = createInjectionEnvironment({ permissionGranted: false });

    await injector.injectActiveYoutubeTabs();
    await adapter.requestPermission();
    await injector.injectActiveYoutubeTabs();
    await injector.injectTabIfEnabled(7, YOUTUBE_WATCH_URL);

    expect(injectScript).not.toHaveBeenCalled();
  });

  it('injects into active YouTube tabs only, skipping other pages', async () => {
    /** 테스트 환경. */
    const { injectScript, injector } = createInjectionEnvironment({
      activeTabs: [
        { id: 1, url: YOUTUBE_WATCH_URL },
        { id: 2, url: 'https://example.com/' },
        { url: YOUTUBE_WATCH_URL },
      ],
      permissionGranted: true,
      storedSetting: true,
    });

    await injector.injectActiveYoutubeTabs();

    expect(injectScript).toHaveBeenCalledTimes(1);
    expect(injectScript).toHaveBeenCalledWith(1);
  });

  it('does not inject into pages that are not supported YouTube pages', async () => {
    /** 테스트 환경. */
    const { injectScript, injector } = createInjectionEnvironment({ permissionGranted: true, storedSetting: true });

    await injector.injectTabIfEnabled(7, 'https://example.com/');

    expect(injectScript).not.toHaveBeenCalled();
  });

  it('refuses popup activation when the thumbnail button is not on', async () => {
    /** 테스트 환경. */
    const { injectScript, injector } = createInjectionEnvironment({ permissionGranted: false });

    await expect(injector.injectActiveYoutubeTabsOrThrow()).rejects.toThrow('썸네일 버튼이 켜져 있지 않아요.');
    expect(injectScript).not.toHaveBeenCalled();
  });
});

/** 실제 권한 adapter에 가짜 Chrome 권한·저장소 API를 붙여 주입기를 만든다. */
function createInjectionEnvironment({
  activeTabs = [{ id: 1, url: YOUTUBE_WATCH_URL }],
  permissionGranted,
  storedSetting,
}: {
  /** 현재 활성 탭 목록. */
  activeTabs?: Array<Pick<chrome.tabs.Tab, 'id' | 'url'>>;
  /** 처음 권한 상태. */
  permissionGranted: boolean;
  /** 처음 저장된 썸네일 버튼 설정. 없으면 설정값이 없는 설치다. */
  storedSetting?: boolean;
}) {
  /** 현재 권한. */
  let granted = permissionGranted;
  /** 저장된 썸네일 버튼 설정. */
  let setting = storedSetting;
  /** 테스트용 Chrome API. */
  const chromeApi = {
    permissions: {
      contains: vi.fn((_permissions: unknown, callback: (result: boolean) => void) => callback(granted)),
      request: vi.fn((_permissions: unknown, callback: (result: boolean) => void) => {
        granted = true;
        callback(true);
      }),
    },
    runtime: { lastError: null },
    storage: {
      local: {
        get: vi.fn((_keys: unknown, callback: (items: Record<string, unknown>) => void) =>
          callback(setting === undefined ? {} : { [YOUTUBE_OVERLAY_SETTING_STORAGE_KEY]: setting }),
        ),
        remove: vi.fn((_key: string, callback: () => void) => callback()),
        set: vi.fn((items: Record<string, unknown>, callback: () => void) => {
          if (YOUTUBE_OVERLAY_SETTING_STORAGE_KEY in items) {
            setting = items[YOUTUBE_OVERLAY_SETTING_STORAGE_KEY] as boolean;
          }

          callback();
        }),
      },
    },
  } as unknown as typeof chrome;
  /** 권한 adapter. */
  const adapter = createYoutubeOverlayAdapter(chromeApi);
  /** 스크립트 주입 기록. */
  const injectScript = vi.fn<(tabId: number) => Promise<void>>().mockResolvedValue(undefined);
  /** Overlay 주입기. */
  const injector = createYoutubeOverlayInjector({
    injectScript,
    permission: adapter,
    queryActiveTabs: () => Promise.resolve(activeTabs as chrome.tabs.Tab[]),
  });

  return { adapter, injectScript, injector };
}
