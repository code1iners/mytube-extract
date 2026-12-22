import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runVideoPreflight } from './video-preflight';

test('does not fallback from the default client during video metadata preflight', async () => {
  /** metadata 요청에 사용한 YouTube client 순서. */
  const clients: string[] = [];

  await assert.rejects(
    runVideoPreflight({
      format: 'bestvideo[height<=720]+bestaudio/best[height<=720]',
      run: async (_sourceUrl, options) => {
        /** 현재 metadata 요청의 player client. */
        const client = String(options.extractorArgs ?? 'default');
        clients.push(client);

        throw Object.assign(new Error('metadata request failed'), {
          stderr: 'ERROR: Requested format is not available',
        });
      },
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    }),
    (error: unknown) => {
      /** preflight가 남긴 구조화 실패 진단. */
      const diagnostic = (error as { diagnostic?: { reason?: string } })
        .diagnostic;

      assert.equal(diagnostic?.reason, 'client-switch-required');
      return true;
    },
  );

  assert.deepEqual(clients, ['default']);
});

test('accepts the reported 1080p video within the 1.5 GiB limit', async () => {
  await runVideoPreflight({
    sourceUrl: 'https://www.youtube.com/watch?v=nGKd4yTP3M8',
    format: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]',
    run: async () => ({
      requested_formats: [
        { format_id: '399', filesize: 895_583_878 },
        { format_id: '251', filesize: 290_705_273 },
      ],
    }),
  });
});

test('accepts exactly 1.5 GiB and rejects one byte above the limit', async () => {
  /** 제한 경계를 실제 preflight 진입점으로 검증한다. */
  const input = {
    sourceUrl: 'https://www.youtube.com/watch?v=nGKd4yTP3M8',
    format: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]',
  };

  await runVideoPreflight({
    ...input,
    run: async () => ({ filesize: 1_610_612_736, format_id: 'boundary' }),
  });
  await assert.rejects(
    runVideoPreflight({
      ...input,
      run: async () => ({ filesize: 1_610_612_737, format_id: 'boundary' }),
    }),
    { errorCode: 'VIDEO_TOO_LARGE' },
  );
});

/** 크기 없이 bitrate만 주는 1080p HLS 영상과 일반 음성의 실제 metadata. */
const HLS_REQUESTED_FORMATS = [
  { filesize: null, filesize_approx: null, format_id: '616', tbr: 4165.122 },
  { filesize: 6_794_806, format_id: '251', tbr: 124.349 },
];

test('estimates the size of HLS formats from bitrate and duration', async () => {
  /** 7분 영상은 추정 크기가 제한 안이라 통과한다. */
  const input = {
    format: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]',
    sourceUrl: 'https://www.youtube.com/watch?v=VQa6yYqa2MU',
  };

  await runVideoPreflight({
    ...input,
    run: async () => ({
      duration: 437,
      requested_formats: HLS_REQUESTED_FORMATS,
    }),
  });
  await assert.rejects(
    runVideoPreflight({
      ...input,
      run: async () => ({
        duration: 7439,
        requested_formats: HLS_REQUESTED_FORMATS,
      }),
    }),
    { errorCode: 'VIDEO_TOO_LARGE' },
  );
});

test('rejects formats whose size cannot be estimated', async () => {
  await assert.rejects(
    runVideoPreflight({
      format: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]',
      run: async () => ({
        duration: null,
        requested_formats: HLS_REQUESTED_FORMATS,
      }),
      sourceUrl: 'https://www.youtube.com/watch?v=VQa6yYqa2MU',
    }),
    { errorCode: 'YOUTUBE_FORMAT_UNAVAILABLE' },
  );
});
