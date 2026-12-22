import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadOnStaleChunk } from '../../src/app/utils/stale-chunk-reload.util';

/** 새로고침 호출을 기록하는 spy. */
const reload = vi.fn();

/** 주어진 저장소를 쓰는 가짜 window를 설치한다. */
function stubWindow(sessionStorage: Pick<Storage, 'getItem' | 'setItem'>) {
  vi.stubGlobal('window', { location: { reload }, sessionStorage });
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-22T00:00:00.000Z') });
});

afterEach(() => {
  reload.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('stale chunk reload', () => {
  it('reloads once and leaves an immediate second failure to the error screen', () => {
    /** 탭이 살아 있는 동안 유지되는 저장값. */
    const values = new Map<string, string>();
    stubWindow({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
    });
    /** 배포 뒤 첫 실패. */
    const first = new Event('vite:preloadError', { cancelable: true });
    /** 새로고침 직후 다시 난 실패. */
    const second = new Event('vite:preloadError', { cancelable: true });

    reloadOnStaleChunk(first);
    reloadOnStaleChunk(second);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);
    expect(second.defaultPrevented).toBe(false);

    vi.advanceTimersByTime(30_000);
    reloadOnStaleChunk(new Event('vite:preloadError', { cancelable: true }));

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload when the tab storage is unavailable', () => {
    stubWindow({
      getItem: () => {
        throw new DOMException('Storage is disabled.', 'SecurityError');
      },
      setItem: () => undefined,
    });

    reloadOnStaleChunk(new Event('vite:preloadError', { cancelable: true }));

    expect(reload).not.toHaveBeenCalled();
  });
});
