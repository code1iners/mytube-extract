/** 마지막 자동 새로고침 시각을 남기는 sessionStorage key. */
const RELOADED_AT_STORAGE_KEY = 'mytube-extract.stale-chunk-reloaded-at';

/** 새로고침해도 다시 실패하면 오류 화면을 보여 줄 간격. */
const RELOAD_GUARD_MS = 30_000;

/**
 * 배포 뒤 사라진 화면 조각을 불러오지 못하면 새 버전으로 한 번 새로고침한다.
 * 새로고침 직후에도 실패하면 그대로 두어 ErrorBoundary가 안내하게 한다.
 */
export function reloadOnStaleChunk(event: Event) {
  /** 현재 시각. */
  const now = Date.now();

  try {
    /** 이 탭에서 마지막으로 자동 새로고침한 시각. */
    const reloadedAt = Number(
      window.sessionStorage.getItem(RELOADED_AT_STORAGE_KEY),
    );

    if (now - reloadedAt < RELOAD_GUARD_MS) {
      return;
    }

    window.sessionStorage.setItem(RELOADED_AT_STORAGE_KEY, String(now));
  } catch {
    // 시각을 남기지 못하면 새로고침이 반복될 수 있어 오류 화면에 맡긴다.
    return;
  }

  event.preventDefault();
  window.location.reload();
}
