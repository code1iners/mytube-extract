import {
  ExtractionJobStatus,
  SubtitleJobStatus,
  type PrismaClient,
} from '@mytube-extract/db';

/** 처리 중인 요청을 되돌리는 데 필요한 Prisma client 표면. */
export type ClaimedJobReleaseClient = Pick<
  PrismaClient,
  'extractionJob' | 'subtitleJob'
>;

/** 이 worker가 지금 처리하고 있는 요청. */
export type ClaimedJobReference = {
  /** worker job 종류. */
  kind: 'download' | 'subtitle';
  /** worker job ID. */
  id: string;
};

/**
 * 종료하는 worker가 처리하던 요청을 다시 대기 상태로 돌린다.
 * 그대로 두면 stuck 복구 기준 시간이 지날 때까지 뒤의 모든 요청이 멈춘다.
 */
export async function releaseClaimedJob(
  client: ClaimedJobReleaseClient,
  claimedJob: ClaimedJobReference,
) {
  if (claimedJob.kind === 'download') {
    await client.extractionJob.updateMany({
      data: {
        progress: null,
        startedAt: null,
        status: ExtractionJobStatus.queued,
      },
      where: { id: claimedJob.id, status: ExtractionJobStatus.processing },
    });
    return;
  }

  await client.subtitleJob.updateMany({
    data: { startedAt: null, status: SubtitleJobStatus.queued },
    where: {
      id: claimedJob.id,
      status: {
        in: [
          SubtitleJobStatus.extracting_audio,
          SubtitleJobStatus.transcribing,
        ],
      },
    },
  });
}
