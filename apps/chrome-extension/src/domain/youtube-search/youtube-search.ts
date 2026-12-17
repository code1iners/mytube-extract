/** YouTube 검색 결과의 영상 하나. 페이지에 없는 값은 null이다. */
export type YoutubeSearchVideo = {
  /** YouTube 영상 ID. */
  videoId: string;
  /** 영상 제목. */
  title: string;
  /** 채널 이름. */
  channelName: string | null;
  /** 영상 길이. 예: `4:07`. */
  duration: string | null;
  /** 줄여 쓴 조회수. 예: `59만회`. */
  viewCount: string | null;
  /** 올린 시기. 예: `3년 전`. */
  publishedTime: string | null;
};

/** 검색 한 번의 결과. 페이지 구조가 달라진 것을 결과 없음으로 알리지 않도록 실패와 구분한다. */
export type YoutubeSearchResult =
  | {
      /** 보여 줄 영상이 있다. */
      kind: 'results';
      /** 페이지 순서대로 정리한 영상 목록. */
      videos: YoutubeSearchVideo[];
    }
  | {
      /** 페이지는 정상이지만 보여 줄 영상이 없다. */
      kind: 'empty';
    }
  | {
      /** YouTube에 연결하지 못했다. */
      kind: 'network-failed';
    }
  | {
      /** 응답이 비정상이거나 페이지 구조가 예상과 다르다. */
      kind: 'page-unreadable';
    };

/** Popup 검색의 현재 상태. 검색을 마치면 그 결과가 그대로 상태가 된다. */
export type PopupSearchState =
  | {
      /** 아직 검색하지 않았다. */
      kind: 'idle';
    }
  | {
      /** YouTube 접근 권한이 없어 안내를 보여 주고 사용자의 허용을 기다린다. */
      kind: 'permission';
    }
  | {
      /** 결과를 기다린다. */
      kind: 'loading';
    }
  | YoutubeSearchResult;

/** YouTube 검색 결과 페이지 주소. */
export const YOUTUBE_SEARCH_PAGE_URL = 'https://www.youtube.com/results';

/** 사용자가 새 탭에서 이어 볼 YouTube 검색 페이지 주소를 만든다. */
export function buildYoutubeSearchPageUrl(query: string): string {
  return `${YOUTUBE_SEARCH_PAGE_URL}?${new URLSearchParams({ search_query: query })}`;
}

/** 브라우저 세션에 남기는 마지막 검색. 검색 기록 목록이 아니라 하나뿐이다. */
export type StoredPopupSearch = {
  /** 마지막으로 검색하려 한 검색어. */
  query: string;
  /** 그 검색어의 결과. 권한 창이나 검색 중에 Popup이 닫혀 결과를 받지 못했으면 null이다. */
  result: YoutubeSearchResult | null;
};

/** 문자열이거나 null인 값인지 확인한다. */
function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/** 저장소에서 읽은 영상 항목이 검색 결과 영상의 모양인지 확인한다. */
function isStoredVideo(value: unknown): value is YoutubeSearchVideo {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  /** 항목의 필드 맵. */
  const video = value as Record<string, unknown>;

  return (
    typeof video.videoId === 'string' &&
    typeof video.title === 'string' &&
    isNullableString(video.channelName) &&
    isNullableString(video.duration) &&
    isNullableString(video.viewCount) &&
    isNullableString(video.publishedTime)
  );
}

/** 저장소에서 읽은 값을 마지막 검색으로 해석한다. 다른 버전이 남긴 값처럼 모양이 맞지 않으면 null이다. */
export function parseStoredPopupSearch(value: unknown): StoredPopupSearch | null {
  // 1. 객체이고 검색어가 있어야 이어 갈 검색이다.
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  /** 저장된 값의 필드 맵. */
  const stored = value as Record<string, unknown>;

  if (typeof stored.query !== 'string' || !stored.query.trim()) {
    return null;
  }

  // 2. 결과를 받기 전에 닫혔다면 검색어만 남아 있다.
  if (stored.result === null || stored.result === undefined) {
    return { query: stored.query, result: null };
  }

  if (typeof stored.result !== 'object') {
    return null;
  }

  /** 저장된 결과의 필드 맵. */
  const result = stored.result as Record<string, unknown>;

  // 3. 결과 종류별로 필요한 필드만 옮겨, 다른 버전이 남긴 여분의 값은 버린다.
  if (result.kind === 'empty' || result.kind === 'network-failed' || result.kind === 'page-unreadable') {
    return { query: stored.query, result: { kind: result.kind } };
  }

  if (result.kind === 'results' && Array.isArray(result.videos) && result.videos.every(isStoredVideo)) {
    return { query: stored.query, result: { kind: 'results', videos: result.videos } };
  }

  return null;
}
