import { describe, expect, it, vi } from 'vitest';
import {
  YOUTUBE_HOST_PERMISSION,
  createYoutubeOverlayAdapter,
} from '../../src/adapters/chrome/youtube-overlay';
import {
  YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY,
  YOUTUBE_OVERLAY_SETTING_STORAGE_KEY,
} from '../../src/adapters/chrome/youtube-overlay-setting';

describe('YouTube overlay adapter', () => {
  it('reads whether the optional YouTube host permission is granted', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      permissionGranted: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).resolves.toBe(true);
    expect(chromeApi.permissions.contains).toHaveBeenCalledWith({
      origins: [YOUTUBE_HOST_PERMISSION],
    }, expect.any(Function));
  });

  it('requests permission from the popup gesture and activates the current tab', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.requestAndEnable()).resolves.toBe(true);
    expect(chromeApi.permissions.request).toHaveBeenCalledWith({
      origins: [YOUTUBE_HOST_PERMISSION],
    }, expect.any(Function));
    expect(chromeApi.runtime.sendMessage).toHaveBeenCalledWith(
      { type: 'youtube-overlay-enable' },
      expect.any(Function),
    );
  });

  it('does not activate the overlay when the user denies permission', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: false,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.requestAndEnable()).resolves.toBe(false);
    expect(chromeApi.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it('rejects isEnabled when chrome.runtime.lastError is set', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      lastError: { message: 'blocked' },
      permissionGranted: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).rejects.toThrow(
      'YouTube 권한 상태를 확인하지 못했어요.',
    );
  });

  it('rejects requestAndEnable when chrome.runtime.lastError is set on the permission request', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      lastError: { message: 'blocked' },
      lastErrorDuring: 'request',
      permissionGranted: false,
      permissionRequestGranted: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.requestAndEnable()).rejects.toThrow(
      'YouTube 권한을 요청하지 못했어요.',
    );
  });

  it('rejects requestAndEnable when the content script does not confirm activation', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: true,
      sendMessageResponse: { message: 'overlay script unavailable', ok: false },
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.requestAndEnable()).rejects.toThrow(
      'overlay script unavailable',
    );
  });

  it('turns the thumbnail button off without removing the YouTube host permission', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      permissionGranted: true,
      storedSetting: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await adapter.disable();

    expect(chromeApi.permissions.remove).not.toHaveBeenCalled();
    await expect(adapter.isEnabled()).resolves.toBe(false);
    expect(await chromeApi.__readPermission()).toBe(true);
    expect(chromeApi.__readSetting()).toBe(false);
  });

  it('keeps the thumbnail button off while the permission is granted and the setting is off', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({ permissionGranted: true, storedSetting: false });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).resolves.toBe(false);
  });

  it('turns the thumbnail button on only when both the setting and the permission are present', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({ permissionGranted: true, storedSetting: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).resolves.toBe(true);
  });

  it('keeps the thumbnail button on after an update for an install that already holds the permission', async () => {
    /** 설정값이 없는 기존 설치. */
    const chromeApi = createChromeApi({ permissionGranted: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).resolves.toBe(true);
    expect(chromeApi.__readSetting()).toBe(true);
  });

  it('stores off as the first setting for an install without the permission', async () => {
    /** 설정값도 권한도 없는 설치. */
    const chromeApi = createChromeApi({ permissionGranted: false });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.isEnabled()).resolves.toBe(false);
    expect(chromeApi.__readSetting()).toBe(false);
  });

  it('does not turn the thumbnail button on when only the permission is requested, as the popup search will do', async () => {
    /** 설정값이 없고 권한도 없는 설치. */
    const chromeApi = createChromeApi({ permissionGranted: false, permissionRequestGranted: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.requestPermission()).resolves.toBe(true);

    expect(chromeApi.runtime.sendMessage).not.toHaveBeenCalled();
    await expect(adapter.isEnabled()).resolves.toBe(false);
    expect(chromeApi.__readSetting()).toBe(false);
  });

  it('finishes the setting migration before it asks for the permission', async () => {
    /** 권한을 이미 가진 기존 설치. */
    const chromeApi = createChromeApi({ permissionGranted: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await adapter.requestPermission();

    // 이관이 요청보다 앞섰으므로 권한 보유 상태가 첫 설정값으로 남는다.
    expect(chromeApi.__readSetting()).toBe(true);
    expect(chromeApi.__storageWriteOrder()).toBeLessThan(chromeApi.__permissionRequestOrder());
  });

  it('shows the thumbnail button off after the permission is revoked outside the popup and does not revive it on a later grant', async () => {
    /** 켜 둔 설치. */
    const chromeApi = createChromeApi({ permissionGranted: true, storedSetting: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    chromeApi.__revokePermissionOutside();

    await expect(adapter.isEnabled()).resolves.toBe(false);

    // 검색 권한만 다시 허용해도 썸네일 버튼은 켜지지 않는다.
    await adapter.requestPermission();
    await expect(adapter.isEnabled()).resolves.toBe(false);
  });

  it('turns the setting on once the permission is granted from the thumbnail switch', async () => {
    /** 권한이 없는 설치. */
    const chromeApi = createChromeApi({ permissionGranted: false, permissionRequestGranted: true });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await adapter.requestAndEnable();

    expect(chromeApi.__readSetting()).toBe(true);
    await expect(adapter.isEnabled()).resolves.toBe(true);
  });

  it('still turns the thumbnail button on when the popup closed during the permission dialog and the user allowed it', async () => {
    /** 권한 창이 떠 있는 동안 Popup이 닫혀 요청 callback이 돌아오지 않는 Chrome. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: true,
      requestCallbackLost: true,
    });
    /** 닫히기 전 Popup의 adapter. 요청은 끝나지 않는다. */
    const closedPopupAdapter = createYoutubeOverlayAdapter(chromeApi);

    void closedPopupAdapter.requestAndEnable();
    await vi.waitFor(() => expect(chromeApi.permissions.request).toHaveBeenCalled());

    // 다음에 Background나 다시 연 Popup이 읽을 때 켜진 상태로 이어진다.
    /** Background의 adapter. */
    const backgroundAdapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(backgroundAdapter.isEnabled()).resolves.toBe(true);
    expect(chromeApi.__readSetting()).toBe(true);
  });

  it('does not turn the thumbnail button on from an old unanswered request when the permission arrives later from the search', async () => {
    /** 오래전에 답을 못 받은 켜기 요청이 남은 Chrome. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: false,
      requestCallbackLost: true,
    });
    /** 요청 시각을 조작할 수 있는 adapter. */
    let now = 1_000_000;
    const closedPopupAdapter = createYoutubeOverlayAdapter(chromeApi, undefined, () => now);

    void closedPopupAdapter.requestAndEnable();
    await vi.waitFor(() => expect(chromeApi.permissions.request).toHaveBeenCalled());

    // 사용자는 거부했고, 한참 뒤 검색 화면에서 같은 권한을 허용한다.
    now += 10 * 60 * 1000;
    /** 검색 화면이 읽는 adapter. */
    const searchAdapter = createYoutubeOverlayAdapter(chromeApi, undefined, () => now);

    chromeApi.__grantPermissionOutside();

    await expect(searchAdapter.isEnabled()).resolves.toBe(false);
  });

  it('does not turn the thumbnail button on when the search asks for the permission shortly after the user refused the thumbnail switch', async () => {
    /** 썸네일 버튼의 권한 창 때문에 Popup이 닫히고 사용자가 거부한 Chrome. */
    const chromeApi = createChromeApi({
      permissionGranted: false,
      permissionRequestGranted: false,
      requestCallbackLost: true,
    });
    /** 요청 시각을 조작할 현재 시각(ms). */
    let now = 1_000_000;
    /** 닫히기 전 Popup의 adapter. 요청은 끝나지 않는다. */
    const closedPopupAdapter = createYoutubeOverlayAdapter(chromeApi, undefined, () => now);

    void closedPopupAdapter.requestAndEnable();
    await vi.waitFor(() => expect(chromeApi.permissions.request).toHaveBeenCalledTimes(1));

    // 1분 뒤 다시 연 Popup의 검색 안내에서 같은 권한을 요청하고, 이번에는 허용한다. 이 창 때문에 Popup이 또 닫힌다.
    now += 60 * 1000;
    /** 검색 화면의 adapter. */
    const searchAdapter = createYoutubeOverlayAdapter(chromeApi, undefined, () => now);

    void searchAdapter.requestPermission();
    await vi.waitFor(() => expect(chromeApi.permissions.request).toHaveBeenCalledTimes(2));
    chromeApi.__grantPermissionOutside();

    /** 허용 직후 설정을 읽는 Background의 adapter. */
    const backgroundAdapter = createYoutubeOverlayAdapter(chromeApi, undefined, () => now);

    await expect(backgroundAdapter.isEnabled()).resolves.toBe(false);
    expect(chromeApi.__readSetting()).toBe(false);
  });

  it('leaves the setting off when the user denies the permission request', async () => {
    /** 권한이 없는 설치. */
    const chromeApi = createChromeApi({ permissionGranted: false, permissionRequestGranted: false });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await adapter.requestAndEnable();

    expect(chromeApi.__readSetting()).toBe(false);
  });

  it('rejects disable when chrome.runtime.lastError is set on saving the setting', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({
      lastError: { message: 'blocked' },
      permissionGranted: true,
    });
    /** YouTube overlay adapter. */
    const adapter = createYoutubeOverlayAdapter(chromeApi);

    await expect(adapter.disable()).rejects.toThrow(
      '썸네일 버튼을 끄지 못했어요.',
    );
  });
});

/** 테스트용 Chrome API를 만든다. 권한과 썸네일 버튼 설정 저장소를 메모리로 흉내 낸다. */
function createChromeApi({
  lastError = null,
  lastErrorDuring = 'all',
  permissionGranted,
  permissionRequestGranted = permissionGranted,
  requestCallbackLost = false,
  sendMessageResponse = { ok: true },
  storedSetting,
}: {
  /** chrome.runtime.lastError 값. */
  lastError?: { message: string } | null;
  /** lastError를 보일 호출. `all`이면 모든 호출에서 보이고, `request`면 권한 요청 callback에서만 보인다. */
  lastErrorDuring?: 'all' | 'request';
  /** 현재 권한 상태. */
  permissionGranted: boolean;
  /** 권한 요청 결과. */
  permissionRequestGranted?: boolean;
  /** 권한 창이 떠 있는 동안 Popup이 닫혀 요청 callback이 돌아오지 않는지 여부. 권한 허용 결과는 Chrome에 반영된다. */
  requestCallbackLost?: boolean;
  /** content script activation 응답. */
  sendMessageResponse?: { message?: string; ok: boolean };
  /** 처음 저장된 썸네일 버튼 설정. 없으면 설정값이 없는 설치다. */
  storedSetting?: boolean;
}) {
  /** Chrome runtime lastError 값. */
  /** 지금 callback을 부르는 중인 Chrome 호출. */
  let activeCall: 'request' | 'other' = 'other';
  const runtime = {
    get lastError() {
      return lastErrorDuring === 'all' || activeCall === lastErrorDuring ? lastError : null;
    },
    sendMessage: vi.fn(
      (
        _message: unknown,
        callback: (response: { message?: string; ok: boolean }) => void,
      ) => callback(sendMessageResponse),
    ),
  };

  /** 현재 권한 상태. */
  let granted = permissionGranted;
  /** 저장된 썸네일 버튼 설정. */
  let setting = storedSetting;
  /** 저장된 켜기 요청 시각. */
  let enableRequestedAt: number | undefined;
  /** 저장·권한 요청 호출 순서를 비교하기 위한 카운터. */
  let sequence = 0;
  /** 마지막 설정 저장 순번. */
  let lastStorageWriteOrder = -1;
  /** 마지막 권한 요청 순번. */
  let lastPermissionRequestOrder = -1;

  return {
    runtime,
    storage: {
      local: {
        get: vi.fn((_keys: unknown, callback: (items: Record<string, unknown>) => void) =>
          callback({
            ...(setting === undefined ? {} : { [YOUTUBE_OVERLAY_SETTING_STORAGE_KEY]: setting }),
            ...(enableRequestedAt === undefined ? {} : { [YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY]: enableRequestedAt }),
          }),
        ),
        set: vi.fn((items: Record<string, unknown>, callback: () => void) => {
          if (YOUTUBE_OVERLAY_SETTING_STORAGE_KEY in items) {
            setting = items[YOUTUBE_OVERLAY_SETTING_STORAGE_KEY] as boolean;
            lastStorageWriteOrder = sequence++;
          }

          if (YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY in items) {
            enableRequestedAt = items[YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY] as number;
          }

          callback();
        }),
        remove: vi.fn((key: string, callback: () => void) => {
          if (key === YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY) {
            enableRequestedAt = undefined;
          }

          callback();
        }),
      },
    },
    permissions: {
      contains: vi.fn(
        (
          _permissions: chrome.permissions.Permissions,
          callback: (result: boolean) => void,
        ) => callback(granted),
      ),
      remove: vi.fn(),
      request: vi.fn(
        (
          _permissions: chrome.permissions.Permissions,
          callback: (granted: boolean) => void,
        ) => {
          lastPermissionRequestOrder = sequence++;
          granted = granted || permissionRequestGranted;

          if (requestCallbackLost) {
            return;
          }

          activeCall = 'request';
          callback(permissionRequestGranted);
          activeCall = 'other';
        },
      ),
    },
    __permissionRequestOrder: () => lastPermissionRequestOrder,
    __readPermission: () => Promise.resolve(granted),
    __grantPermissionOutside: () => {
      granted = true;
    },
    __readSetting: () => setting,
    __revokePermissionOutside: () => {
      granted = false;
    },
    __storageWriteOrder: () => lastStorageWriteOrder,
  } as unknown as typeof chrome & {
    /** 마지막 권한 요청 순번. */
    __permissionRequestOrder(): number;
    /** 현재 권한 상태. */
    __readPermission(): Promise<boolean>;
    /** Chrome이 권한을 허용한 것처럼 만든다. */
    __grantPermissionOutside(): void;
    /** 저장된 설정. */
    __readSetting(): boolean | undefined;
    /** Chrome 확장 프로그램 설정에서 권한을 취소한 것처럼 만든다. */
    __revokePermissionOutside(): void;
    /** 마지막 설정 저장 순번. */
    __storageWriteOrder(): number;
  };
}
