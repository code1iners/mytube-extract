/**
 * 운영에서 추출하는 worker 코드로 실제 YouTube 영상을 받아 보는 실통합 검사.
 *
 * mock 없이 실제 yt-dlp와 ffmpeg를 쓰며 DB와 R2에는 연결하지 않는다.
 * `.husky/pre-push`가 `pnpm --filter worker run test:youtube:real`로 실행한다.
 */
import { ExtractionType } from '@mytube-extract/db';
import {
  getDownloaderDiagnostic,
  type YoutubeDlExecute,
} from '@mytube-extract/media-downloader';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { exec as youtubeExec } from 'youtube-dl-exec';
import { downloadExtractionJob } from '../src/download-job';
import { runVideoPreflight } from '../src/video-preflight';
import {
  createDownloadYoutubeOptions,
  createYtDlpFormat,
} from '../src/worker.logic';

/** 받아 볼 영상과 품질. 기존 고정 영상과 client fallback 회귀 대상을 함께 확인한다. */
const REAL_YOUTUBE_CASES = [
  {
    allowEnvironmentSkip: true,
    description: '기존 고정 영상을 mp4 360p로 받는다',
    quality: 360,
    type: ExtractionType.video,
    url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  },
  {
    allowEnvironmentSkip: true,
    description: '기존 고정 영상을 mp3 128kbps로 받는다',
    quality: 128,
    type: ExtractionType.audio,
    url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  },
  {
    allowEnvironmentSkip: false,
    description: 'known-good 영상을 mp3 320kbps로 받는다',
    quality: 320,
    type: ExtractionType.audio,
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  },
  {
    allowEnvironmentSkip: false,
    description: 'known-good 영상을 mp4 1080p로 받는다',
    quality: 1080,
    type: ExtractionType.video,
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  },
  {
    allowEnvironmentSkip: false,
    description: '기존 실패 영상을 mp3 320kbps로 받는다',
    quality: 320,
    type: ExtractionType.audio,
    url: 'https://www.youtube.com/watch?v=a0iBRRoDnDw',
  },
  {
    allowEnvironmentSkip: false,
    description: '기존 실패 영상을 mp4 1080p로 받는다',
    quality: 1080,
    type: ExtractionType.video,
    url: 'https://www.youtube.com/watch?v=a0iBRRoDnDw',
  },
];

/** 실제 검사 하나의 입력. */
type RealYoutubeCase = (typeof REAL_YOUTUBE_CASES)[number];

/** 우리 코드가 고칠 수 없는 환경 요인. 허용한 영상에서 이 이유로 실패하면 건너뛴다. */
const SKIPPABLE_DIAGNOSTIC_REASONS = new Set([
  'network-unreachable',
  'youtube-auth-required',
]);

/** 영상 하나를 받는 데 허용하는 시간. */
const CASE_TIMEOUT_MS = 90_000;

/** ffprobe subprocess 호출 함수. */
const execFileAsync = promisify(execFile);

for (const testCase of REAL_YOUTUBE_CASES) {
  test(testCase.description, { timeout: CASE_TIMEOUT_MS }, async (context) => {
    /** worker가 만든 결과 파일 경로. */
    let outputPath: string;

    try {
      outputPath = await extractWithWorkerCode(testCase);
    } catch (error) {
      /** 실패 원인 분류. */
      const reason = getDownloaderDiagnostic(error)?.reason;

      // 네트워크 단절·봇 차단이면 건너뛰고, 나머지는 실패로 남겨 push를 막는다.
      if (
        testCase.allowEnvironmentSkip &&
        reason &&
        SKIPPABLE_DIAGNOSTIC_REASONS.has(reason)
      ) {
        context.skip(`환경 요인 (reason=${reason})`);
        return;
      }

      throw error;
    }

    try {
      assert.ok(existsSync(outputPath), '결과 파일이 없다');
      assert.ok(statSync(outputPath).size > 0, '결과 파일이 비어 있다');
      await assertQualityCap(outputPath, testCase);
    } finally {
      await rm(dirname(outputPath), { force: true, recursive: true });
    }
  });
}

/** 운영과 같은 순서로 영상 preflight와 다운로드를 실행한다. */
async function extractWithWorkerCode({ quality, type, url }: RealYoutubeCase) {
  /** 요청 품질에 맞는 yt-dlp format selector. */
  const format = createYtDlpFormat(type, String(quality));

  // 영상은 다운로드 전에 형식과 크기를 확인한다.
  if (type === ExtractionType.video) {
    await runVideoPreflight({ format, sourceUrl: url });
  }

  return downloadExtractionJob({
    createYoutubeOptions: (outputPath) =>
      createDownloadYoutubeOptions({
        ffmpegLocation: process.env.FFMPEG_LOCATION || undefined,
        format,
        outputPath,
        type,
      }),
    execute: youtubeExec as unknown as YoutubeDlExecute,
    sourceUrl: url,
    type,
  });
}

/** 결과 파일의 audio bitrate 또는 video 높이가 요청 상한 이하인지 확인한다. */
async function assertQualityCap(
  path: string,
  { quality, type }: RealYoutubeCase,
) {
  /** 오디오 결과인지 여부. */
  const isAudio = type === ExtractionType.audio;
  /** ffprobe 출력. */
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    isAudio ? 'a:0' : 'v:0',
    '-show_entries',
    `stream=${isAudio ? 'bit_rate' : 'height'}:format=bit_rate`,
    '-of',
    'json',
    path,
  ]);
  /** ffprobe JSON 결과. */
  const metadata = JSON.parse(stdout) as {
    /** stream에 bitrate가 없을 때 쓰는 container 정보. */
    format?: { bit_rate?: string };
    /** 선택한 stream 목록. */
    streams?: Array<{ bit_rate?: string; height?: number }>;
  };
  /** 실제 품질 값. */
  const measured = Number(
    isAudio
      ? (metadata.streams?.[0]?.bit_rate ?? metadata.format?.bit_rate)
      : metadata.streams?.[0]?.height,
  );

  assert.ok(Number.isFinite(measured), '품질 값을 읽지 못했다');
  assert.ok(
    measured <= (isAudio ? quality * 1000 : quality),
    `요청한 품질 상한을 넘었다: ${measured}`,
  );
}
