import {
  type DownloadDisplayStatus,
  createProgressLabel,
} from '../../domain/download-request/download-request';
import type { SubtitleDisplayStatus } from '../../domain/subtitle-request/subtitle-request';
import { ROUTE_PATHS } from '../constants/route-paths.constant';

/** 문서 제목에 붙이는 서비스 이름. */
const DOCUMENT_TITLE_SUFFIX = 'MyTube Extract';

/** route별 문서 제목. 탭 목록·방문 기록·스크린리더가 화면을 구분하는 근거다. */
const ROUTE_DOCUMENT_TITLES: Record<string, string> = {
  [ROUTE_PATHS.video]: '영상 추출',
  [ROUTE_PATHS.subtitles]: '자막 추출',
  [ROUTE_PATHS.history]: '요청 내역',
  [ROUTE_PATHS.settings]: '설정',
};

/** 진행률 숫자 없이 문서 제목에 쓰는 작업 상태. */
const JOB_STATUS_TITLES: Partial<
  Record<DownloadDisplayStatus | SubtitleDisplayStatus, string>
> = {
  completed: '완료',
  expired: '만료',
  failed: '실패',
  queued: '대기 중',
};

/** 문서 제목에 상태를 표시할 작업. */
type DocumentTitleJob = {
  /** 화면 표시 상태. */
  displayStatus: DownloadDisplayStatus | SubtitleDisplayStatus;
  /** 서버가 확인한 진행률. */
  progress: number | null;
};

/** route와 현재 작업으로 문서 제목을 만든다. 좁은 탭에서도 보이도록 작업 상태를 맨 앞에 둔다. */
export function createDocumentTitle(
  pathname: string,
  job: DocumentTitleJob | null = null,
) {
  /** 현재 작업의 짧은 상태. 작업이 없으면 비운다. */
  const jobTitle =
    job &&
    (JOB_STATUS_TITLES[job.displayStatus] ??
      createProgressLabel(job) ??
      '처리 중');

  return [jobTitle, ROUTE_DOCUMENT_TITLES[pathname], DOCUMENT_TITLE_SUFFIX]
    .filter(Boolean)
    .join(' · ');
}
