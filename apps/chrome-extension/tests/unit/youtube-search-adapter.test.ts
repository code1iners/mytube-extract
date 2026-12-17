import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createYoutubeSearchAdapter } from '../../src/adapters/youtube/youtube-search';

/** 저장해 둔 YouTube 검색 결과 페이지를 읽는다. 추적 값은 걷어 내고 실제 응답의 구조와 영상 정보만 남긴 파일이다. */
function readPageFixture(name: string): string {
  return fs.readFileSync(path.resolve(__dirname, '../fixtures/youtube-search', `${name}.html`), 'utf8');
}

/** 결과 페이지로 응답하는 검색 adapter를 만든다. */
function createAdapterForPage(html: string, init: ResponseInit = { status: 200 }) {
  /** 가짜 fetch 함수. */
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(html, init));

  return { adapter: createYoutubeSearchAdapter({ fetch: fetchMock }), fetchMock };
}

/** 영상 항목 하나를 만든다. 저장한 페이지에 없는 예외적인 값만 바꿔 쓴다. */
function createVideoItem(videoId: string, overrides: Record<string, unknown> = {}) {
  return {
    videoRenderer: {
      lengthText: { simpleText: '3:00' },
      ownerText: { runs: [{ text: '테스트 채널' }] },
      publishedTimeText: { simpleText: '1일 전' },
      shortViewCountText: { accessibility: { accessibilityData: { label: '조회수 5천회' } }, simpleText: '5천' },
      title: { runs: [{ text: `영상 ${videoId}` }] },
      videoId,
      ...overrides,
    },
  };
}

/** 주어진 항목만 담은 결과 페이지를 만든다. */
function createPage(items: unknown[]): string {
  /** 실제 페이지와 같은 경로의 초기 데이터. */
  const initialData = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: items } }] } },
      },
    },
  };

  return `<html><body><script>var ytInitialData = ${JSON.stringify(initialData)};</script></body></html>`;
}

describe('youtube search adapter', () => {
  it('reads the video ID, title, channel, length, view count and upload time of each result in page order', async () => {
    /** 저장한 페이지로 응답하는 adapter. */
    const { adapter } = createAdapterForPage(readPageFixture('results'));

    /** 검색 결과. */
    const result = await adapter.search('토마토 파스타 만들기');

    expect(result.kind).toBe('results');
    expect(result.kind === 'results' && result.videos).toHaveLength(20);
    expect(result.kind === 'results' && result.videos.slice(0, 2)).toEqual([
      {
        channelName: '소소황 Cook & Eat',
        duration: '2:20',
        publishedTime: '4년 전',
        title: '[토마토 파스타] 무조건 성공하는 쉬운 레시피. 연말에 간편하게 분위기 내기 좋은 요리에요😄',
        videoId: '4qYZuxc-8KY',
        viewCount: '148만회',
      },
      expect.objectContaining({ duration: '4:07', publishedTime: '3년 전', videoId: '_iKUeCkqi9I', viewCount: '59만회' }),
    ]);
  });

  it('asks youtube.com for the Korean regular-video results without sending cookies', async () => {
    /** 저장한 페이지로 응답하는 adapter와 가짜 fetch. */
    const { adapter, fetchMock } = createAdapterForPage(readPageFixture('results'));

    await adapter.search('밥 & 국 #1');

    /** 보낸 요청의 주소와 옵션. */
    const [requestUrl, init] = fetchMock.mock.calls[0];
    /** 요청한 결과 페이지 주소. */
    const url = new URL(String(requestUrl));

    expect(url.origin + url.pathname).toBe('https://www.youtube.com/results');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      gl: 'KR',
      hl: 'ko',
      search_query: '밥 & 국 #1',
      sp: 'EgIQAQ==',
    });
    expect(init).toMatchObject({ credentials: 'omit' });
    // 요청 출처를 꾸미지 않는다.
    expect(init).not.toHaveProperty('headers');
    expect(init).not.toHaveProperty('referrer');
  });

  it('leaves out live streams but keeps finished streams with a plain upload time', async () => {
    /** 저장한 페이지로 응답하는 adapter. */
    const { adapter } = createAdapterForPage(readPageFixture('results-with-live'));

    /** 검색 결과. */
    const result = await adapter.search('뉴스 라이브');

    expect(result.kind === 'results' && result.videos).toEqual([
      expect.objectContaining({ duration: '1:47:50', publishedTime: '13시간 전', videoId: 'mqGSuiMaPC4' }),
      expect.objectContaining({ duration: '1:33:54', publishedTime: '3주 전', videoId: 'G-KFNpfv_zg' }),
      expect.objectContaining({ duration: '1:32:47', publishedTime: '8일 전', videoId: 'CUCVb8OKB-k' }),
    ]);
  });

  it('leaves out scheduled streams, Shorts, repeated videos and items that are not videos', async () => {
    /** 저장한 페이지로 응답하는 adapter. */
    const { adapter } = createAdapterForPage(
      createPage([
        { adSlotRenderer: { videoId: 'adVIDEO0001' } },
        createVideoItem('firstVID001'),
        createVideoItem('upcomVID001', { lengthText: undefined, upcomingEventData: { startTime: '1797600000' } }),
        createVideoItem('shortVID001', {
          thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'SHORTS' } }],
        }),
        { playlistRenderer: { playlistId: 'PL1' } },
        createVideoItem('firstVID001', { title: { runs: [{ text: '같은 영상' }] } }),
        createVideoItem('secondVID01'),
      ]),
    );

    /** 검색 결과. */
    const result = await adapter.search('검색어');

    expect(result.kind === 'results' && result.videos.map((video) => [video.videoId, video.title])).toEqual([
      ['firstVID001', '영상 firstVID001'],
      ['secondVID01', '영상 secondVID01'],
    ]);
  });

  it('leaves only the missing values empty', async () => {
    /** 저장한 페이지로 응답하는 adapter. */
    const { adapter } = createAdapterForPage(
      createPage([
        createVideoItem('bareVIDEO01', {
          lengthText: undefined,
          publishedTimeText: undefined,
          shortViewCountText: undefined,
        }),
      ]),
    );

    expect(await adapter.search('검색어')).toEqual({
      kind: 'results',
      videos: [
        {
          channelName: '테스트 채널',
          duration: null,
          publishedTime: null,
          title: '영상 bareVIDEO01',
          videoId: 'bareVIDEO01',
          viewCount: null,
        },
      ],
    });
  });

  it.each([
    ['the page says there are no results', readPageFixture('no-results')],
    [
      'every video on the page is live',
      createPage([
        createVideoItem('liveVIDEO01', { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }] }),
      ]),
    ],
  ])('reports no results when %s', async (_situation, html) => {
    expect(await createAdapterForPage(html).adapter.search('검색어')).toEqual({ kind: 'empty' });
  });

  it.each([
    ['has no initial data', '<html><body>잠시만 기다려 주세요</body></html>'],
    ['has broken initial data', '<script>var ytInitialData = {"contents":;</script>'],
    ['moved the result list', '<script>var ytInitialData = {"contents":{"newSearchRenderer":{}}};</script>'],
    ['has an empty result list without saying so', createPage([])],
    ['renamed the video items', createPage([{ lockupViewModel: { contentId: 'firstVID001' } }])],
    [
      'renamed every video except a live one',
      createPage([
        createVideoItem('liveVIDEO01', { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }] }),
        { lockupViewModel: { contentId: 'firstVID001' } },
      ]),
    ],
    ['changed the inside of video items', createPage([{ videoRenderer: { id: 'firstVID001', headline: '영상' } }])],
  ])('reports an unreadable page, not an empty search, when the page %s', async (_change, html) => {
    expect(await createAdapterForPage(html).adapter.search('검색어')).toEqual({ kind: 'page-unreadable' });
  });

  it('reports an unreadable page for an error response', async () => {
    /** 저장한 페이지로 응답하는 adapter. */
    const { adapter } = createAdapterForPage(readPageFixture('results'), { status: 429 });

    expect(await adapter.search('검색어')).toEqual({ kind: 'page-unreadable' });
  });

  it('reports an unreadable page when YouTube redirects to another page', async () => {
    /** redirect를 따라가지 않을 때 브라우저가 돌려주는 응답. 생성자로는 만들 수 없어 필요한 값만 흉내 낸다. */
    const redirectResponse = { ok: false, status: 0, type: 'opaqueredirect' } as Response;
    /** 가짜 fetch 함수. */
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(redirectResponse);

    expect(await createYoutubeSearchAdapter({ fetch: fetchMock }).search('검색어')).toEqual({ kind: 'page-unreadable' });
    // 따라가면 권한 없는 주소에서 막혀 인터넷 연결 문제로 잘못 알리게 된다.
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it.each([
    ['the request cannot reach YouTube', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'the connection drops while reading the page',
      () => Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(new TypeError('network error')) } as Response),
    ],
  ])('reports a network failure when %s', async (_situation, respond) => {
    expect(await createYoutubeSearchAdapter({ fetch: vi.fn(respond) }).search('검색어')).toEqual({ kind: 'network-failed' });
  });

  it('gives up as a network failure when YouTube does not answer', async () => {
    vi.useFakeTimers();

    try {
      /** 중단 신호가 올 때까지 끝나지 않는 fetch. */
      const fetchMock = vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      );
      /** 검색 결과. */
      const result = createYoutubeSearchAdapter({ fetch: fetchMock }).search('검색어');

      await vi.advanceTimersByTimeAsync(15_000);

      expect(await result).toEqual({ kind: 'network-failed' });
    } finally {
      vi.useRealTimers();
    }
  });
});
