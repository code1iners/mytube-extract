import { type StoredPopupSearch, parseStoredPopupSearch } from '../../domain/youtube-search/youtube-search';

/** 마지막 검색을 담는 session storage key. */
export const POPUP_SEARCH_SESSION_STORAGE_KEY = 'popupSearch';

/** 마지막 검색을 브라우저 세션 동안만 남기는 저장소 adapter. */
export type PopupSearchSessionAdapter = {
  /** 저장된 마지막 검색을 읽는다. 없거나 해석할 수 없으면 null이다. */
  load(): Promise<StoredPopupSearch | null>;
  /** 마지막 검색을 하나만 남기도록 덮어쓴다. */
  save(search: StoredPopupSearch): Promise<void>;
};

/** Chrome session storage adapter를 만든다. 브라우저를 끄면 Chrome이 값을 지우므로 검색 흔적이 오래 남지 않는다. */
export function createPopupSearchSessionAdapter(chromeApi: typeof chrome = chrome): PopupSearchSessionAdapter {
  return {
    load() {
      return new Promise((resolve, reject) => {
        chromeApi.storage.session.get(POPUP_SEARCH_SESSION_STORAGE_KEY, (items) => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('마지막 검색을 불러오지 못했어요.'));
            return;
          }

          resolve(parseStoredPopupSearch(items?.[POPUP_SEARCH_SESSION_STORAGE_KEY]));
        });
      });
    },
    save(search) {
      return new Promise((resolve, reject) => {
        chromeApi.storage.session.set({ [POPUP_SEARCH_SESSION_STORAGE_KEY]: search }, () => {
          if (chromeApi.runtime.lastError) {
            reject(new Error('마지막 검색을 저장하지 못했어요.'));
            return;
          }

          resolve();
        });
      });
    },
  };
}
