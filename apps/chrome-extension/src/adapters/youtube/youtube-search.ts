import { isYoutubeVideoId } from '../../domain/download-options/download-options';
import {
  type YoutubeSearchResult,
  type YoutubeSearchVideo,
  YOUTUBE_SEARCH_PAGE_URL,
} from '../../domain/youtube-search/youtube-search';

/** YouTube 검색 adapter 의존성. */
export type YoutubeSearchAdapterDependencies = {
  /** HTTP 요청 실행 함수. */
  fetch?: typeof fetch;
};

/** YouTube 검색 adapter. */
export type YoutubeSearchAdapter = {
  /** 검색어로 YouTube 검색 결과를 가져온다. 실패도 결과 종류로 돌려주고 reject하지 않는다. */
  search(query: string): Promise<YoutubeSearchResult>;
};

/** 한국어·한국 지역과 일반 영상 필터를 지정한 결과 페이지 주소 값. */
const SEARCH_PAGE_PARAMS = { gl: 'KR', hl: 'ko', sp: 'EgIQAQ==' };
/** YouTube가 답하지 않을 때 기다리는 최대 시간(ms). 평소 응답은 1초 안팎이다. */
const SEARCH_TIMEOUT_MS = 15_000;
/** 결과 페이지가 초기 데이터를 담는 script의 시작. */
const INITIAL_DATA_START = /var ytInitialData\s*=\s*/;
/** 끝난 라이브의 올린 시기 앞에 붙는 말. */
const STREAMED_PREFIX = /^스트리밍 시간:\s*/;

/** YouTube 검색 adapter를 만든다. */
export function createYoutubeSearchAdapter(
  dependencies: YoutubeSearchAdapterDependencies = {},
): YoutubeSearchAdapter {
  /** HTTP 요청 실행 함수. 부르는 시점의 전역 fetch를 쓴다. */
  const fetchImplementation: typeof fetch = dependencies.fetch ?? ((input, init) => fetch(input, init));

  return {
    async search(query) {
      /** 응답이 없을 때 요청과 본문 읽기를 함께 끊는 controller. */
      const abortController = new AbortController();
      /** 최대 대기 시간 timer. */
      const timeout = setTimeout(() => abortController.abort(), SEARCH_TIMEOUT_MS);

      try {
        /** 결과 페이지 응답. */
        const response = await fetchImplementation(
          `${YOUTUBE_SEARCH_PAGE_URL}?${new URLSearchParams({ search_query: query, ...SEARCH_PAGE_PARAMS })}`,
          {
            // 사용자의 YouTube 검색 기록과 추천에 영향을 주지 않게 로그인 정보를 보내지 않는다.
            credentials: 'omit',
            // 동의·차단 확인 페이지로 보내면 따라가지 않는다. 따라가면 권한 없는 주소에서 막혀 연결 실패와 구분할 수 없다.
            redirect: 'manual',
            signal: abortController.signal,
          },
        );

        return response.ok ? readSearchPage(await response.text()) : { kind: 'page-unreadable' };
      } catch {
        return { kind: 'network-failed' };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

/** 결과 페이지 HTML에서 검색 결과를 읽는다. */
function readSearchPage(html: string): YoutubeSearchResult {
  /** 결과 목록의 항목. */
  const items = readResultItems(readInitialData(html));
  /** 그중 영상 항목. */
  const renderers = items.map((item) => getField(item, 'videoRenderer')).filter((renderer) => renderer !== undefined);
  /** 받을 수 있는 일반 영상 항목. */
  const regularRenderers = renderers.filter((renderer) => !isExcludedVideo(renderer));
  /** 영상 ID별 영상. 같은 영상은 먼저 나온 것만 남긴다. */
  const videosById = new Map<string, YoutubeSearchVideo>();

  regularRenderers.forEach((renderer) => {
    /** 읽은 영상. */
    const video = readVideo(renderer);

    if (video && !videosById.has(video.videoId)) {
      videosById.set(video.videoId, video);
    }
  });

  if (videosById.size > 0) {
    return { kind: 'results', videos: [...videosById.values()] };
  }

  // 결과가 없다는 안내가 있거나 항목이 모두 제외한 영상일 때만 결과 없음이다. 나머지는 구조가 달라져 읽지 못한 것이다.
  /** 페이지가 결과 없음을 직접 알리는지 여부. */
  const saysNoResults = items.some((item) => getField(item, 'backgroundPromoRenderer') !== undefined);
  /** 목록의 모든 항목이 제외한 영상인지 여부. 모르는 항목이 섞였으면 일부만 구조가 바뀐 페이지일 수 있다. */
  const excludedEveryVideo = items.length > 0 && renderers.length === items.length && regularRenderers.length === 0;

  return { kind: saysNoResults || excludedEveryVideo ? 'empty' : 'page-unreadable' };
}

/** 진행 중·예정 라이브와 쇼츠인지 확인한다. */
function isExcludedVideo(renderer: unknown): boolean {
  /** 썸네일 위 시간 표시의 종류. 일반 영상은 `DEFAULT`다. */
  const timeStatusStyles = toArray(getField(renderer, 'thumbnailOverlays')).map((overlay) =>
    getField(overlay, 'thumbnailOverlayTimeStatusRenderer', 'style'),
  );
  /** 영상에 붙은 배지의 종류. */
  const badgeStyles = toArray(getField(renderer, 'badges')).map((badge) =>
    getField(badge, 'metadataBadgeRenderer', 'style'),
  );

  return (
    getField(renderer, 'upcomingEventData') !== undefined ||
    badgeStyles.includes('BADGE_STYLE_TYPE_LIVE_NOW') ||
    timeStatusStyles.some((style) => style === 'LIVE' || style === 'UPCOMING' || style === 'SHORTS')
  );
}

/** 페이지에 포함된 초기 데이터를 꺼낸다. 페이지의 스크립트는 실행하지 않고 JSON으로만 읽는다. 없거나 깨졌으면 null이다. */
function readInitialData(html: string): unknown {
  /** 초기 데이터 script의 시작 위치. */
  const start = INITIAL_DATA_START.exec(html);

  if (!start) {
    return null;
  }

  // JSON 안의 `<`는 `\u003c`로 적혀 있어, 처음 만나는 닫는 태그가 이 script의 끝이다.
  /** 초기 데이터 JSON. */
  const json = html.slice(start.index + start[0].length).split('</script>', 1)[0].trim().replace(/;$/, '');

  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** 초기 데이터에서 결과 목록의 항목을 순서대로 모은다. */
function readResultItems(initialData: unknown): unknown[] {
  /** 결과 목록의 구역. */
  const sections = getField(
    initialData,
    'contents',
    'twoColumnSearchResultsRenderer',
    'primaryContents',
    'sectionListRenderer',
    'contents',
  );

  return toArray(sections).flatMap((section) => toArray(getField(section, 'itemSectionRenderer', 'contents')));
}

/** 영상 항목을 읽는다. 영상 ID나 제목이 없으면 null이다. */
function readVideo(renderer: unknown): YoutubeSearchVideo | null {
  /** 영상 ID. */
  const videoId = getField(renderer, 'videoId');
  /** 영상 제목. */
  const title = readText(getField(renderer, 'title'));

  if (!isYoutubeVideoId(videoId) || !title) {
    return null;
  }

  return {
    channelName: readText(getField(renderer, 'ownerText')) ?? readText(getField(renderer, 'longBylineText')),
    duration: readText(getField(renderer, 'lengthText')),
    publishedTime: readText(getField(renderer, 'publishedTimeText'))?.replace(STREAMED_PREFIX, '') || null,
    title,
    videoId,
    viewCount: readViewCount(renderer),
  };
}

/** 줄여 쓴 조회수(`59만회`)를 읽는다. 화면 글자에는 단위가 없어 접근성 이름에서 읽는다. */
function readViewCount(renderer: unknown): string | null {
  /** 조회수 문장. 예: `조회수 59만회`. */
  const label = getField(renderer, 'shortViewCountText', 'accessibility', 'accessibilityData', 'label');

  return (typeof label === 'string' && /^조회수 (\S+회)$/.exec(label)?.[1]) || null;
}

/** YouTube의 글자 값(`simpleText` 또는 나뉜 `runs`)을 한 줄로 읽는다. 비어 있으면 null이다. */
function readText(value: unknown): string | null {
  /** 나뉘지 않은 글자. */
  const simpleText = getField(value, 'simpleText');
  /** 이어 붙인 글자. */
  const text =
    typeof simpleText === 'string'
      ? simpleText
      : toArray(getField(value, 'runs'))
          .map((run) => getField(run, 'text'))
          .filter((part) => typeof part === 'string')
          .join('');

  return text.trim() || null;
}

/** 구조를 믿을 수 없는 값에서 경로를 따라 내려간다. 중간이 끊기면 undefined다. */
function getField(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (current, key) =>
      typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
    value,
  );
}

/** 배열이 아니면 빈 배열로 본다. */
function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
