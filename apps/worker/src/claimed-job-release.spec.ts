import { ExtractionJobStatus, SubtitleJobStatus } from '@mytube-extract/db';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  releaseClaimedJob,
  type ClaimedJobReleaseClient,
} from './claimed-job-release';

/** updateMany 호출을 기록하는 가짜 Prisma client를 만든다. */
function createRecordingClient() {
  /** 테이블별 updateMany 입력 기록. */
  const calls: Array<{ input: unknown; table: string }> = [];
  /** 한 테이블의 updateMany를 기록하는 대역. */
  const createTable = (table: string) => ({
    updateMany: async (input: unknown) => {
      calls.push({ input, table });
      return { count: 1 };
    },
  });

  return {
    calls,
    client: {
      extractionJob: createTable('extractionJob'),
      subtitleJob: createTable('subtitleJob'),
    } as unknown as ClaimedJobReleaseClient,
  };
}

test('returns only the claimed download job to the queue while it is processing', async () => {
  /** 호출을 기록하는 client. */
  const { calls, client } = createRecordingClient();

  await releaseClaimedJob(client, { id: 'job-1', kind: 'download' });

  assert.deepEqual(calls, [
    {
      input: {
        data: {
          progress: null,
          startedAt: null,
          status: ExtractionJobStatus.queued,
        },
        where: { id: 'job-1', status: ExtractionJobStatus.processing },
      },
      table: 'extractionJob',
    },
  ]);
});

test('returns the claimed subtitle job to the queue from either working status', async () => {
  /** 호출을 기록하는 client. */
  const { calls, client } = createRecordingClient();

  await releaseClaimedJob(client, { id: 'job-2', kind: 'subtitle' });

  assert.deepEqual(calls, [
    {
      input: {
        data: { startedAt: null, status: SubtitleJobStatus.queued },
        where: {
          id: 'job-2',
          status: {
            in: [
              SubtitleJobStatus.extracting_audio,
              SubtitleJobStatus.transcribing,
            ],
          },
        },
      },
      table: 'subtitleJob',
    },
  ]);
});
