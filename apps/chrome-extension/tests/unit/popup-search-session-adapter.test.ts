import { describe, expect, it, vi } from 'vitest';
import {
  POPUP_SEARCH_SESSION_STORAGE_KEY,
  createPopupSearchSessionAdapter,
} from '../../src/adapters/chrome/popup-search-session';

/** 테스트용 Chrome session storage를 만든다. */
function createChromeApi({ lastError = null, stored }: { lastError?: { message: string } | null; stored?: unknown }) {
  return {
    runtime: { lastError },
    storage: {
      session: {
        get: vi.fn((_key: string, callback: (items: Record<string, unknown>) => void) =>
          callback(stored === undefined ? {} : { [POPUP_SEARCH_SESSION_STORAGE_KEY]: stored }),
        ),
        set: vi.fn((_items: Record<string, unknown>, callback: () => void) => callback()),
      },
    },
  } as unknown as typeof chrome;
}

/** 테스트용 검색 결과 영상. */
const video = {
  channelName: '채널',
  duration: '4:07',
  publishedTime: '3년 전',
  title: '토마토 파스타',
  videoId: 'pastaVID001',
  viewCount: '59만회',
};

describe('popup search session adapter', () => {
  it('keeps only one last search under a single key', async () => {
    /** 테스트용 Chrome API. */
    const chromeApi = createChromeApi({});
    /** 세션 저장소 adapter. */
    const adapter = createPopupSearchSessionAdapter(chromeApi);

    await adapter.save({ query: '토마토 파스타', result: { kind: 'results', videos: [video] } });

    expect(chromeApi.storage.session.set).toHaveBeenCalledExactlyOnceWith(
      { [POPUP_SEARCH_SESSION_STORAGE_KEY]: { query: '토마토 파스타', result: { kind: 'results', videos: [video] } } },
      expect.any(Function),
    );
  });

  it.each([
    ['results', { kind: 'results', videos: [video] }],
    ['empty', { kind: 'empty' }],
    ['network failure', { kind: 'network-failed' }],
    ['unreadable page', { kind: 'page-unreadable' }],
    ['no result yet', null],
  ])('loads a stored search with %s', async (_name, result) => {
    /** 세션 저장소 adapter. */
    const adapter = createPopupSearchSessionAdapter(createChromeApi({ stored: { query: '토마토 파스타', result } }));

    await expect(adapter.load()).resolves.toEqual({ query: '토마토 파스타', result });
  });

  it.each([
    ['nothing stored', undefined],
    ['a blank query', { query: '  ', result: null }],
    ['a result of another shape', { query: '파스타', result: { kind: 'unknown' } }],
    ['a video without a title', { query: '파스타', result: { kind: 'results', videos: [{ videoId: 'abc' }] } }],
    ['a value that is not an object', '파스타'],
  ])('treats %s as no last search', async (_name, stored) => {
    /** 세션 저장소 adapter. */
    const adapter = createPopupSearchSessionAdapter(createChromeApi({ stored }));

    await expect(adapter.load()).resolves.toBeNull();
  });

  it('rejects when chrome.runtime.lastError is set', async () => {
    /** 세션 저장소 adapter. */
    const adapter = createPopupSearchSessionAdapter(createChromeApi({ lastError: { message: 'blocked' } }));

    await expect(adapter.load()).rejects.toThrow('마지막 검색을 불러오지 못했어요.');
    await expect(adapter.save({ query: '파스타', result: null })).rejects.toThrow('마지막 검색을 저장하지 못했어요.');
  });
});
