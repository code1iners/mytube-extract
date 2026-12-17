import {
  type YoutubeOverlayEnableResponse,
  YOUTUBE_OVERLAY_ENABLE_MESSAGE_TYPE,
} from '../../features/youtube-overlay/youtube-overlay-message';
import {
  type YoutubeOverlaySettingStore,
  createYoutubeOverlaySettingStore,
} from './youtube-overlay-setting';

/** 켜기 요청 뒤 허용 결과를 이어받을 수 있는 시간(ms). 권한 창에 답하는 데 걸리는 시간보다 넉넉하게 잡는다. */
const ENABLE_REQUEST_VALID_MS = 2 * 60 * 1000;

/** YouTube 선택 Host Permission. */
export const YOUTUBE_HOST_PERMISSION = 'https://www.youtube.com/*';

/**
 * 썸네일 Overlay adapter.
 * 썸네일 버튼 설정(켜짐 여부)과 YouTube 접근 권한은 따로 다룬다. Overlay는 둘 다 있을 때만 켜진 것으로 본다.
 */
export type YoutubeOverlayAdapter = {
  /** YouTube 접근 권한이 있는지 읽는다. 썸네일 버튼 설정과 관계없다. */
  hasPermission(): Promise<boolean>;
  /** 썸네일 버튼이 켜져 있는지 읽는다. 설정이 켜져 있고 권한도 있을 때만 true다. 설정값이 없는 기존 설치는 먼저 이관한다. */
  isEnabled(): Promise<boolean>;
  /** 사용자 gesture에서 YouTube 접근 권한만 요청한다. 썸네일 버튼 설정은 켜지 않는다. 설정 이관을 먼저 끝낸 뒤 요청하며, 허용되면 true다. */
  requestPermission(): Promise<boolean>;
  /** 사용자 gesture에서 권한을 요청하고, 허용되면 썸네일 버튼 설정을 켠 뒤 현재 탭에 Overlay를 활성화한다. */
  requestAndEnable(): Promise<boolean>;
  /** 썸네일 버튼 설정만 끈다. YouTube 접근 권한은 그대로 둔다. 저장하지 못하면 reject한다. */
  disable(): Promise<void>;
};

/** Chrome YouTube Overlay adapter를 만든다. */
export function createYoutubeOverlayAdapter(
  chromeApi: typeof chrome = chrome,
  settingStore: YoutubeOverlaySettingStore = createYoutubeOverlaySettingStore(chromeApi),
  now: () => number = Date.now,
): YoutubeOverlayAdapter {
  /** YouTube 선택 Host Permission 보유 여부를 읽는다. */
  function hasPermission(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      chromeApi.permissions.contains(
        { origins: [YOUTUBE_HOST_PERMISSION] },
        (granted) => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('YouTube 권한 상태를 확인하지 못했어요.'));
            return;
          }

          resolve(granted);
        },
      );
    });
  }

  /**
   * 저장된 설정과 현재 권한을 맞춰 썸네일 버튼이 켜져 있는지 돌려준다.
   * - 설정값이 없는 기존 설치는 현재 권한 보유 여부를 첫 설정값으로 저장한다. 업데이트 전에 켜 둔 사용자는 그대로 켜진 상태가 된다.
   * - 설정은 켜져 있는데 권한이 밖에서 취소됐으면 설정도 꺼 둔다. 나중에 권한만 다시 허용돼도 썸네일 버튼이 되살아나지 않게 한다.
   */
  async function reconcileEnabled(): Promise<boolean> {
    /** 현재 권한 보유 여부. */
    const granted = await hasPermission();
    /** 저장된 썸네일 버튼 설정. */
    const stored = await settingStore.read();

    if (stored === null) {
      // 설정값이 없는 기존 설치다. 현재 권한 보유 여부를 첫 설정값으로 삼는다.
      await settingStore.write(granted);

      return granted;
    }

    if (stored && !granted) {
      // 켜 둔 뒤 권한이 밖에서 취소됐다. 설정도 꺼 둬야 이후 권한이 다시 허용돼도 되살아나지 않는다.
      await settingStore.write(false);

      return false;
    }

    if (!stored && granted && (await hasRecentEnableRequest())) {
      // 권한 창에 답하는 사이 Popup이 닫혀 켜기를 끝내지 못했다. 허용됐으니 이어서 켠다.
      await settingStore.write(true);
      await settingStore.writeEnableRequestedAt(null);

      return true;
    }

    return stored && granted;
  }

  /** 방금 전에 Popup 스위치로 켜기를 요청했는지 확인한다. */
  async function hasRecentEnableRequest(): Promise<boolean> {
    /** 마지막 켜기 요청 시각. */
    const requestedAt = await settingStore.readEnableRequestedAt();

    return requestedAt !== null && now() - requestedAt <= ENABLE_REQUEST_VALID_MS;
  }

  /** YouTube 선택 Host Permission을 요청한다. 설정 이관은 호출 전에 끝나 있어야 한다. */
  function requestPermissionOnly(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      chromeApi.permissions.request(
        { origins: [YOUTUBE_HOST_PERMISSION] },
        (granted) => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('YouTube 권한을 요청하지 못했어요.'));
            return;
          }

          resolve(granted);
        },
      );
    });
  }

  return {
    hasPermission,
    isEnabled: reconcileEnabled,
    async requestPermission() {
      // 이관 전에 요청하면 허용 직후의 권한이 첫 설정값으로 저장돼 검색만 허용해도 썸네일 버튼이 켜진다.
      await reconcileEnabled();
      // 앞서 썸네일 버튼 켜기를 거부했다면 그 요청 시각이 남아 있을 수 있다. 지우지 않으면 이번 허용을 켜기 요청의 답으로 이어받는다.
      await settingStore.writeEnableRequestedAt(null);

      return requestPermissionOnly();
    },
    async requestAndEnable() {
      // 권한 창 때문에 Popup이 닫혀 아래 쓰기가 실행되지 못해도, 허용됐다면 다음 읽기가 이 요청을 이어받는다.
      await reconcileEnabled();
      await settingStore.writeEnableRequestedAt(now());

      if (!(await requestPermissionOnly())) {
        await settingStore.writeEnableRequestedAt(null);

        return false;
      }

      await settingStore.write(true);
      await settingStore.writeEnableRequestedAt(null);

      return new Promise((resolve, reject) => {
        chromeApi.runtime.sendMessage(
          { type: YOUTUBE_OVERLAY_ENABLE_MESSAGE_TYPE },
          (response: YoutubeOverlayEnableResponse | undefined) => {
            if (chromeApi.runtime.lastError) {
              reject(new Error('썸네일 버튼을 켜지 못했어요.'));
              return;
            }

            if (!response?.ok) {
              reject(
                new Error(
                  response?.message ?? '썸네일 버튼을 켜지 못했어요.',
                ),
              );
              return;
            }

            resolve(true);
          },
        );
      });
    },
    async disable() {
      try {
        await settingStore.write(false);
      } catch {
        throw new Error('썸네일 버튼을 끄지 못했어요.');
      }
    },
  };
}
