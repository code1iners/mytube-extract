import {
  type YoutubeOverlayEnableResponse,
  YOUTUBE_OVERLAY_ENABLE_MESSAGE_TYPE,
} from '../../features/youtube-overlay/youtube-overlay-message';
import {
  type YoutubeOverlaySettingStore,
  createYoutubeOverlaySettingStore,
} from './youtube-overlay-setting';

/** YouTube 선택 Host Permission. */
export const YOUTUBE_HOST_PERMISSION = 'https://www.youtube.com/*';

/**
 * 썸네일 Overlay adapter.
 * 썸네일 버튼 설정(켜짐 여부)과 YouTube 접근 권한은 따로 다룬다. Overlay는 둘 다 있을 때만 켜진 것으로 본다.
 */
export type YoutubeOverlayAdapter = {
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
      await settingStore.write(granted);

      return granted;
    }

    if (stored && !granted) {
      await settingStore.write(false);

      return false;
    }

    return stored && granted;
  }

  /** 설정 이관을 끝낸 뒤 YouTube 선택 Host Permission을 요청한다. */
  async function requestPermission(): Promise<boolean> {
    // 이관 전에 요청하면 허용 직후의 권한이 첫 설정값으로 저장돼 검색만 허용해도 썸네일 버튼이 켜진다.
    await reconcileEnabled();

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
    isEnabled: reconcileEnabled,
    requestPermission,
    async requestAndEnable() {
      if (!(await requestPermission())) {
        return false;
      }

      await settingStore.write(true);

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
