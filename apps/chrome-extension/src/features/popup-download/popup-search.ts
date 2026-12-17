import { type PopupSearchSessionAdapter } from '../../adapters/chrome/popup-search-session';
import { type YoutubeOverlayAdapter } from '../../adapters/chrome/youtube-overlay';
import { type YoutubeSearchAdapter } from '../../adapters/youtube/youtube-search';
import {
  type PopupSearchState,
  type StoredPopupSearch,
  type YoutubeSearchResult,
} from '../../domain/youtube-search/youtube-search';

/** Popup 검색 snapshot. */
export type PopupSearchSnapshot = {
  /** 마지막으로 검색한 검색어. 아직 검색하지 않았으면 빈 문자열이다. */
  query: string;
  /** 그 검색어의 현재 상태. */
  state: PopupSearchState;
};

/** Popup 검색 의존성. */
export type PopupSearchDependencies = {
  /** YouTube 검색 adapter. */
  youtubeSearch: YoutubeSearchAdapter;
  /** YouTube 접근 권한을 읽고 요청하는 adapter. 썸네일 버튼 설정은 건드리지 않는다. */
  youtubeOverlay: Pick<YoutubeOverlayAdapter, 'hasPermission' | 'requestPermission'>;
  /** 마지막 검색을 브라우저 세션 동안 남기는 저장소. */
  searchSession: PopupSearchSessionAdapter;
};

/** Popup 검색. 바뀐 상태는 `onChange`로 알린다. */
export type PopupSearch = {
  /** 검색어로 검색한다. 빈 검색어는 무시하고, 권한이 없으면 안내 상태로 둔다. */
  submit(query: string): Promise<void>;
  /** 안내에서 Chrome 권한을 요청하고, 허용되면 검색칸에 남은 검색어로 검색한다. 검색칸이 비었으면 안내를 부른 검색어를 쓴다. */
  allowAccess(query: string): Promise<void>;
  /**
   * 저장해 둔 마지막 검색을 이어 간다. 결과가 있으면 그대로 보이고, 없으면(권한 창이나 검색 중에 Popup이 닫혔다)
   * 권한이 있을 때 그 검색어로 다시 검색한다. 이미 이번 Popup에서 검색했다면 아무것도 하지 않는다.
   * 첫 상태를 반영한 뒤 돌아오며, 이어서 하는 검색의 응답은 기다리지 않는다.
   */
  restore(stored: StoredPopupSearch): Promise<void>;
};

/** 아직 검색하지 않은 상태. */
export const INITIAL_POPUP_SEARCH: PopupSearchSnapshot = { query: '', state: { kind: 'idle' } };

/** Popup 검색을 만든다. */
export function createPopupSearch(
  dependencies: PopupSearchDependencies,
  onChange: (snapshot: PopupSearchSnapshot) => void,
): PopupSearch {
  /** 현재 검색 상태. */
  let current = INITIAL_POPUP_SEARCH;
  /** 사용자가 마지막으로 검색하려 한 검색어. 권한 창이 떠 있는 동안 새로 제출한 검색어도 담는다. */
  let latestQuery = '';
  /** 마지막으로 시작한 검색의 순번. 순번이 다른 응답은 이전 검색의 늦은 응답이다. */
  let latestRun = 0;
  /** Chrome 권한 창의 답을 기다리는지 여부. 창이 겹쳐 뜨지 않게 한다. */
  let isRequestingAccess = false;
  /** 마지막 검색 저장의 꼬리. 저장이 뒤섞여 이전 검색이 남지 않게 순서대로 잇는다. */
  let pendingSave: Promise<void> = Promise.resolve();

  /** 검색 상태를 바꾸고 알린다. */
  function update(snapshot: PopupSearchSnapshot) {
    current = snapshot;
    onChange(snapshot);
  }

  /** 마지막 검색을 저장한다. 저장하지 못해도 검색은 계속되므로 실패는 삼킨다. */
  function persist(query: string, result: YoutubeSearchResult | null) {
    pendingSave = pendingSave
      .then(() => dependencies.searchSession.save({ query, result }))
      .catch(() => {});
  }

  /** YouTube 접근 권한이 있는지 읽는다. 읽지 못하면 안내에서 다시 요청할 수 있게 없는 것으로 본다. */
  async function hasAccess(): Promise<boolean> {
    try {
      return await dependencies.youtubeOverlay.hasPermission();
    } catch {
      return false;
    }
  }

  /** Chrome 권한을 요청한다. 거부와 요청 오류 모두 안내에 남아 다시 허용할 수 있으므로 구분하지 않는다. */
  async function requestAccess(): Promise<boolean> {
    try {
      return await dependencies.youtubeOverlay.requestPermission();
    } catch {
      return false;
    }
  }

  /** 검색 중 상태로 바꾼다. */
  function startLoading(query: string) {
    update({ query, state: { kind: 'loading' } });
  }

  /** 검색 중 상태인 검색의 응답을 반영하고 남긴다. 그 사이 새 검색이 시작됐으면 응답을 버린다. */
  async function finish(query: string, currentRun: number) {
    /** 검색 결과. adapter가 예상 밖으로 던져도 검색 중에 멈추지 않게 읽기 실패로 알린다. */
    const result = await dependencies.youtubeSearch.search(query).catch((): YoutubeSearchResult => ({ kind: 'page-unreadable' }));

    if (currentRun === latestRun) {
      update({ query, state: result });
      persist(query, result);
    }
  }

  /** 권한이 있으면 검색 중 상태로 바꾸고 true를, 없으면 안내 상태로 두고 false를 돌려준다. 새 검색이 시작됐으면 아무것도 하지 않고 false다. */
  async function beginWithAccess(query: string, currentRun: number): Promise<boolean> {
    /** YouTube 접근 권한 보유 여부. */
    const accessible = await hasAccess();

    // 권한을 읽는 사이 다음 검색어가 제출됐다.
    if (currentRun !== latestRun) {
      return false;
    }

    if (!accessible) {
      update({ query, state: { kind: 'permission' } });
      return false;
    }

    startLoading(query);

    return true;
  }

  return {
    async submit(query) {
      /** 앞뒤 공백을 뗀 검색어. */
      const trimmedQuery = query.trim();

      if (!trimmedQuery) {
        return;
      }

      latestQuery = trimmedQuery;
      // 권한 창이나 검색 중에 Popup이 닫혀도 이어 갈 수 있게 결과를 받기 전에 검색어부터 남긴다.
      persist(trimmedQuery, null);

      /** 이번 검색의 순번. 이전 검색의 응답은 이 시점부터 버린다. */
      const currentRun = ++latestRun;

      if (await beginWithAccess(trimmedQuery, currentRun)) {
        await finish(trimmedQuery, currentRun);
      }
    },
    async allowAccess(query) {
      if (current.state.kind !== 'permission' || isRequestingAccess) {
        return;
      }

      latestQuery = query.trim() || current.query;
      // Chrome 권한 창이 뜨면 Popup이 닫힐 수 있으므로 요청 전에 검색어를 남긴다.
      persist(latestQuery, null);
      isRequestingAccess = true;

      /** 사용자가 허용했는지 여부. */
      const granted = await requestAccess();

      isRequestingAccess = false;

      // 권한 창이 떠 있는 동안 새 검색어를 제출했을 수 있어, 마지막 검색어로 검색한다.
      if (granted && current.state.kind === 'permission') {
        /** 이번 검색의 순번. */
        const currentRun = ++latestRun;

        startLoading(latestQuery);
        await finish(latestQuery, currentRun);
      }
    },
    async restore(stored) {
      // Popup이 열리는 동안 사용자가 이미 검색했다면 그 검색이 더 최신이다.
      if (latestRun > 0) {
        return;
      }

      latestQuery = stored.query;

      if (stored.result) {
        update({ query: stored.query, state: stored.result });
        return;
      }

      /** 이어서 하는 검색의 순번. */
      const currentRun = ++latestRun;
      if (await beginWithAccess(stored.query, currentRun)) {
        // 결과가 오기 전에 화면을 보여 주도록 응답은 기다리지 않는다. 응답이 오면 `finish`가 상태에 반영한다.
        void finish(stored.query, currentRun);
      }
    },
  };
}
