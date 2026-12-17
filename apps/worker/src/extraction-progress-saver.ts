import { createSafeErrorLog } from '@mytube-extract/media-downloader';

/** 진행률을 다시 저장하기까지 두는 최소 간격. */
const PROGRESS_SAVE_INTERVAL_MS = 2_000;

/** 모든 트랙을 다 받았음을 뜻하는 진행률. */
const DOWNLOAD_FINISHED_PROGRESS = 100;

/**
 * 다운로드가 알리는 추출 진행률을 저장 간격에 맞춰 저장하는 함수를 만든다.
 * 저장은 추출을 기다리게 하지 않으며, 실패해도 기록만 남긴다.
 */
export function createExtractionProgressSaver(
  save: (progress: number | null) => Promise<void>,
) {
  /** 마지막으로 저장을 요청한 값. 처리를 시작한 요청은 빈 값이다. */
  let lastProgress: number | null = null;
  /** 마지막으로 저장을 요청한 시각. */
  let lastSavedAt = Number.NEGATIVE_INFINITY;
  /** 늦게 끝난 저장이 새 값을 덮지 않도록 순서대로 잇는 작업. */
  let saving = Promise.resolve();

  return (progress: number | null) => {
    if (progress === lastProgress) {
      return;
    }

    /** 간격과 관계없이 바로 저장할 값인지 여부. */
    const isImmediate =
      progress === null || progress === DOWNLOAD_FINISHED_PROGRESS;
    /** 저장 간격을 재는 현재 시각. */
    const now = Date.now();

    if (!isImmediate && now - lastSavedAt < PROGRESS_SAVE_INTERVAL_MS) {
      return;
    }

    lastProgress = progress;
    lastSavedAt = now;
    saving = saving
      .then(() => save(progress))
      .catch((error: unknown) => {
        console.warn(
          `Extraction progress save failed: ${createSafeErrorLog(error)}`,
        );
      });
  };
}
