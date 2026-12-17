import { type DownloadJob } from './download-job';

/** 썸네일 진행 테두리의 모양. 무대·검색 결과·최근 요청 화면이 같은 값을 그린다. */
export type ProgressBorder =
  | {
      /** 테두리가 없다. 끝났거나 실패·만료했거나 요청하지 않은 상태다. */
      kind: 'none';
    }
  | {
      /** 진행률을 모르는 동안 짧은 선이 테두리를 따라 돈다. */
      kind: 'running';
    }
  | {
      /** 실제로 받은 만큼 테두리가 차오른다. */
      kind: 'filled';
      /** 찬 비율(0~99 정수). */
      percent: number;
    };

/** 최근 요청 화면에 글자로 보이는 진행 상태. */
export type ProgressLabel = '서버 확인 중' | '대기 중' | '받는 중' | '마무리 중' | '완료';

/** job 하나의 진행 표시 정보. 테두리 모양과 상태 글자를 함께 정해 화면마다 다시 해석하지 않게 한다. */
export type JobProgress = {
  /** 썸네일 테두리 모양. */
  border: ProgressBorder;
  /** 상태 글자. 진행 상태가 아니면 null이다. 최근 요청 화면만 눈에 보이게 쓰고, 그 밖의 화면은 보조 기술에만 전한다. */
  label: ProgressLabel | null;
};

/** job은 아직 없고 요청을 보내는 중일 때의 진행 표시. 값을 모르므로 도는 선만 보인다. */
export const SUBMITTING_PROGRESS: JobProgress = { border: { kind: 'running' }, label: '서버 확인 중' };

/** 진행 표시가 없는 상태. */
export const NO_JOB_PROGRESS: JobProgress = { border: { kind: 'none' }, label: null };

/**
 * job의 상태와 진행률에서 진행 표시를 도출한다. 서버의 상태별 진행률 표와 같은 규칙이다.
 * 대기와 값 없음은 도는 선, 0~99는 찬 테두리, 처리 중 100은 도는 선(마무리 중), 완료는 테두리 없음이다.
 */
export function deriveJobProgress(job: Pick<DownloadJob, 'displayStatus' | 'progress' | 'status'>): JobProgress {
  if (job.displayStatus === 'expired') {
    return NO_JOB_PROGRESS;
  }

  if (job.status === 'queued') {
    return { border: { kind: 'running' }, label: '대기 중' };
  }

  if (job.status === 'completed') {
    return { border: { kind: 'none' }, label: '완료' };
  }

  if (job.status === 'failed') {
    return NO_JOB_PROGRESS;
  }

  // 처리 중이다. 서버가 값을 만들지 못했으면 대기와 같은 도는 선으로 둔다.
  if (job.progress === null || !Number.isFinite(job.progress)) {
    return { border: { kind: 'running' }, label: '대기 중' };
  }

  if (job.progress >= 100) {
    return { border: { kind: 'running' }, label: '마무리 중' };
  }

  return { border: { kind: 'filled', percent: Math.max(0, Math.floor(job.progress)) }, label: '받는 중' };
}
