import { type DownloadMode, parseYoutubeVideoId } from '../download-options/download-options';
import { type DownloadQuality } from '../download-options/quality-options';

export type { DownloadQuality };

/** 다운로드 job 실제 상태. */
export type DownloadJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

/** 만료를 반영한 화면 표시 상태. */
export type DownloadJobDisplayStatus = DownloadJobStatus | 'expired';

/** 다운로드 job 실패 코드. */
export type DownloadJobErrorCode =
  | 'INVALID_URL'
  | 'EXTRACTION_FAILED'
  | 'VIDEO_TOO_LARGE'
  | 'YOUTUBE_AUTH_REQUIRED'
  | 'YOUTUBE_FORMAT_UNAVAILABLE'
  | 'UPLOAD_FAILED'
  | 'UNKNOWN';

/** 같은 조건으로 다시 요청해도 같은 이유로 실패하는 실패 코드. 형식이나 품질을 바꿔야 결과가 달라질 수 있다. */
const NON_RETRYABLE_ERROR_CODES: ReadonlySet<DownloadJobErrorCode> = new Set([
  'INVALID_URL',
  'VIDEO_TOO_LARGE',
  'YOUTUBE_AUTH_REQUIRED',
  'YOUTUBE_FORMAT_UNAVAILABLE',
]);

/**
 * 같은 조건으로 다시 시도할 만한 실패인지 판정한다. 무대, 검색 결과, Chrome 알림이 이 규칙 하나를 함께 쓴다.
 * 서버 연결 실패처럼 실패 코드가 없는 경우와 알 수 없는 실패는 일시적일 수 있으므로 다시 시도할 수 있다.
 */
export function isRetryableDownloadFailure(errorCode: DownloadJobErrorCode | null): boolean {
  return errorCode === null || !NON_RETRYABLE_ERROR_CODES.has(errorCode);
}

/** 다운로드 job 상태 snapshot. */
export type DownloadJob = {
  /** job ID. */
  jobId: string;
  /** 실제 job 상태. */
  status: DownloadJobStatus;
  /** 화면 표시 상태. */
  displayStatus: DownloadJobDisplayStatus;
  /** 상태 기반 진행률. */
  progress: number | null;
  /** 추출 형식. */
  type: DownloadMode;
  /** 선택 품질 값. */
  quality: DownloadQuality;
  /** 요청 생성 시각. */
  createdAt: string;
  /** API가 돌려준 원본 YouTube 주소. 이 필드가 생기기 전에 저장된 job은 null이다. */
  sourceUrl: string | null;
  /** 요청 시점에 보존한 원본 영상 제목. 서버가 모르거나 예전 저장 job이면 null이다. */
  title: string | null;
  /** 보관 기간 일수. */
  retentionDays: number;
  /** 완료된 파일의 절대 다운로드 URL. API base URL 기준으로 이미 resolve된 값이다. */
  downloadUrl: string | null;
  /** 실패 코드. */
  errorCode: DownloadJobErrorCode | null;
  /** 사용자 표시 메시지. */
  message: string;
};

/** 다운로드 job 생성 입력. */
export type CreateDownloadJobInput = {
  /** API base URL. */
  apiBaseUrl: string;
  /** 다운로드 형식. */
  type: DownloadMode;
  /** 원본 YouTube URL. */
  sourceUrl: string;
  /** 선택 품질 값. */
  quality: DownloadQuality;
};

/** job의 원본 주소에서 YouTube 영상 ID를 얻는다. 원본 주소가 없는 예전 job이나 지원하지 않는 주소면 null이다. */
export function getDownloadJobVideoId(job: Pick<DownloadJob, 'sourceUrl'>): string | null {
  return job.sourceUrl ? parseYoutubeVideoId(job.sourceUrl) : null;
}

/** job 목록을 요청 생성 시각 최신순으로 정렬한 새 목록을 만든다. 시각이 같으면 원래 순서를 유지한다. */
export function sortDownloadJobsNewestFirst(jobs: readonly DownloadJob[]): DownloadJob[] {
  return [...jobs].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

/** 영상 ID별 가장 최신 job을 고른다. 원본 영상을 모르는 예전 job은 빠진다. */
export function selectLatestJobByVideoId(jobs: readonly DownloadJob[]): Map<string, DownloadJob> {
  /** 영상 ID별 최신 job. */
  const latestJobs = new Map<string, DownloadJob>();

  // 최신순으로 돌기 때문에 영상마다 처음 만난 job이 가장 최신이다.
  sortDownloadJobsNewestFirst(jobs).forEach((job) => {
    /** job 원본 영상 ID. */
    const videoId = getDownloadJobVideoId(job);

    if (videoId && !latestJobs.has(videoId)) {
      latestJobs.set(videoId, job);
    }
  });

  return latestJobs;
}

/** 한 영상의 가장 최신 job을 찾는다. 없으면 null이다. */
export function findLatestVideoJob(jobs: readonly DownloadJob[], videoId: string): DownloadJob | null {
  return selectLatestJobByVideoId(jobs).get(videoId) ?? null;
}

/** storage에 남아 있는 job 값. 원본 주소·제목 필드가 생기기 전 버전이 저장한 job에는 두 필드가 없다. */
export type StoredDownloadJob = Omit<DownloadJob, 'sourceUrl' | 'title'> &
  Partial<Pick<DownloadJob, 'sourceUrl' | 'title'>>;

/** 예전 버전이 저장한 job도 현재 job 모양으로 읽히도록 빠진 원본 주소·제목을 null로 채운다. */
export function restoreStoredDownloadJob(job: StoredDownloadJob): DownloadJob {
  return { ...job, sourceUrl: job.sourceUrl ?? null, title: job.title ?? null };
}
