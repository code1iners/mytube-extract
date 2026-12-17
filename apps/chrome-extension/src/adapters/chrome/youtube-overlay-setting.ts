/** 썸네일 버튼을 켰는지 저장하는 chrome.storage.local key. YouTube 접근 권한과 따로 저장한다. */
export const YOUTUBE_OVERLAY_SETTING_STORAGE_KEY = 'youtubeOverlayEnabled';

/** 썸네일 버튼 설정 저장소. */
export type YoutubeOverlaySettingStore = {
  /** 저장된 설정을 읽는다. 아직 저장한 적이 없으면 null이다. */
  read(): Promise<boolean | null>;
  /** 설정을 저장한다. */
  write(enabled: boolean): Promise<void>;
};

/** Chrome storage 기반 썸네일 버튼 설정 저장소를 만든다. */
export function createYoutubeOverlaySettingStore(
  chromeApi: typeof chrome = chrome,
): YoutubeOverlaySettingStore {
  return {
    read() {
      return new Promise((resolve, reject) => {
        chromeApi.storage.local.get([YOUTUBE_OVERLAY_SETTING_STORAGE_KEY], (items) => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('썸네일 버튼 설정을 확인하지 못했어요.'));
            return;
          }

          /** 저장된 값. 불리언이 아니면 저장한 적 없는 것으로 본다. */
          const stored = items[YOUTUBE_OVERLAY_SETTING_STORAGE_KEY];

          resolve(typeof stored === 'boolean' ? stored : null);
        });
      });
    },
    write(enabled) {
      return new Promise((resolve, reject) => {
        chromeApi.storage.local.set({ [YOUTUBE_OVERLAY_SETTING_STORAGE_KEY]: enabled }, () => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('썸네일 버튼 설정을 저장하지 못했어요.'));
            return;
          }

          resolve();
        });
      });
    },
  };
}
