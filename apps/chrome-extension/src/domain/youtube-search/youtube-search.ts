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
