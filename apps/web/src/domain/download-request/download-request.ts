import { z } from 'zod';
import type { SubtitleDisplayStatus } from '../subtitle-request/subtitle-request';

/** MyTube Extract 다운로드 형식. */
export type DownloadMode = 'audio' | 'video';

/** 다운로드 품질 key. */
export type DownloadQuality = '128' | '192' | '320' | '360' | '720' | '1080';

/** 다운로드 job 상태. */
export type DownloadJobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed';

/** 화면 표시 상태. */
export type DownloadDisplayStatus = DownloadJobStatus | 'expired';

/** 다운로드 실패 코드. */
export type DownloadErrorCode =
  | 'INVALID_URL'
  | 'EXTRACTION_FAILED'
  | 'VIDEO_TOO_LARGE'
  | 'YOUTUBE_AUTH_REQUIRED'
  | 'YOUTUBE_FORMAT_UNAVAILABLE'
  | 'UPLOAD_FAILED'
  | 'UNKNOWN';

/** 다운로드 입력 검증 결과. */
export type DownloadValidation =
  | {
      /** 검증 상태. */
      kind: 'empty';
      /** 사용자 표시 메시지. */
      message: string;
    }
  | {
      /** 검증 상태. */
      kind: 'invalid';
      /** 사용자 표시 메시지. */
      message: string;
    }
  | {
      /** 검증 상태. */
      kind: 'ready';
      /** 사용자 표시 메시지. */
      message: string;
    };

/** 다운로드 API 응답. */
export type DownloadResponse = {
  /** 다운로드 job ID. */
  jobId: string;
  /** 실제 job 상태. */
  status: DownloadJobStatus;
  /** asset 만료까지 반영한 표시 상태. */
  displayStatus: DownloadDisplayStatus;
  /** 추출 진행률(0~100 정수). 처리 중 null은 모름, 100은 다 받고 마무리 중을 뜻한다. */
  progress: number | null;
  /** 추출 형식. */
  type: DownloadMode;
  /** 선택 품질. */
  quality: DownloadQuality;
  /** 요청 시작 시각. */
  createdAt: string;
  /** 서버가 저장한 YouTube 원본 영상 링크. */
  sourceUrl: string;
  /** 요청에 처음 보존한 원본 영상 제목. */
  title: string | null;
  /** 보관 기간 일수. */
  retentionDays: number;
  /** 완료된 파일 다운로드 URL. */
  downloadUrl: string | null;
  /** 실패 코드. */
  errorCode: DownloadErrorCode | null;
  /** 사용자 표시 메시지. */
  message: string;
};

/** 다운로드 상태 응답의 필수 계약을 검증한다. */
export const downloadResponseSchema = z.object({
  /** 생성 시각. */
  createdAt: z.string(),
  /** asset 만료까지 반영한 표시 상태. */
  displayStatus: z.enum(['queued', 'processing', 'completed', 'failed', 'expired']),
  /** 완료된 파일 다운로드 URL. */
  downloadUrl: z.string().nullable(),
  /** 실패 코드. */
  errorCode: z
    .enum([
      'INVALID_URL',
      'EXTRACTION_FAILED',
      'VIDEO_TOO_LARGE',
      'YOUTUBE_AUTH_REQUIRED',
      'YOUTUBE_FORMAT_UNAVAILABLE',
      'UPLOAD_FAILED',
      'UNKNOWN',
    ])
    .nullable(),
  /** 다운로드 job ID. */
  jobId: z.string(),
  /** 사용자 표시 메시지. */
  message: z.string(),
  /** 추출 진행률. 모르면 null이다. */
  progress: z.number().nullable(),
  /** 선택 품질. */
  quality: z.enum(['128', '192', '320', '360', '720', '1080']),
  /** 보관 기간 일수. */
  retentionDays: z.number(),
  /** 서버가 저장한 YouTube 원본 영상 링크. */
  sourceUrl: z.string().url(),
  /** DB에 저장된 실제 job 상태. */
  status: z.enum(['queued', 'processing', 'completed', 'failed']),
  /** 요청에 처음 보존한 원본 영상 제목. */
  title: z.string().nullable(),
  /** 추출 형식. */
  type: z.enum(['audio', 'video']),
});

/** 검증된 다운로드 상태 응답 타입. */
export type ParsedDownloadResponse = z.infer<typeof downloadResponseSchema>;

/** YouTube video ID 형식. */
const YOUTUBE_VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

/** 영상 주소를 받는 YouTube host 목록. */
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);

/** 경로에 video ID가 들어가는 주소 형식. */
const YOUTUBE_ID_PATH_PATTERN = /^\/(?:shorts|live)\//;

/** 다운로드 요청 입력값 schema. */
export const downloadDraftSchema = z.object({
  /** 사용자가 입력한 YouTube URL. */
  sourceUrl: z
    .string()
    .trim()
    .min(1, 'YouTube URL을 입력해 주세요.')
    .refine(isSupportedYoutubeUrl, '지원하는 YouTube URL을 입력해 주세요.'),
  /** 다운로드 형식. */
  mode: z.enum(['audio', 'video']),
  /** 선택 품질 값. */
  quality: z.enum(['128', '192', '320', '360', '720', '1080']),
});

/** 다운로드 요청 입력값. */
export type DownloadDraft = z.infer<typeof downloadDraftSchema>;

/** 앱 초기 입력값. */
export const INITIAL_DOWNLOAD_DRAFT: DownloadDraft = {
  mode: 'audio',
  quality: '320',
  sourceUrl: '',
};

/** audio 품질 선택지. */
export const AUDIO_QUALITY_OPTIONS = [
  { label: '128 kbps', value: '128' },
  { label: '192 kbps', value: '192' },
  { label: '320 kbps', value: '320' },
] as const;

/** video 품질 선택지. */
export const VIDEO_QUALITY_OPTIONS = [
  { label: '360p', value: '360' },
  { label: '720p', value: '720' },
  { label: '1080p', value: '1080' },
] as const;

/** 다운로드 형식별 기본 품질을 반환한다. */
export function getDefaultDownloadQuality(mode: DownloadMode): DownloadQuality {
  return mode === 'audio' ? '320' : '1080';
}

/** 다운로드 입력값을 검증한다. */
export function validateDownloadDraft(
  draft: DownloadDraft,
): DownloadValidation {
  /** 앞뒤 공백을 제거한 원본 URL. */
  const sourceUrl = draft.sourceUrl.trim();

  if (!sourceUrl) {
    return {
      kind: 'empty',
      message: 'YouTube URL을 입력해 주세요.',
    };
  }

  /** 다운로드 입력 schema 검증 결과. */
  const parsedDraft = downloadDraftSchema.safeParse(draft);

  if (!parsedDraft.success) {
    /** 첫 번째 검증 메시지. */
    const message =
      parsedDraft.error.issues[0]?.message ?? '입력값을 확인해 주세요.';

    return {
      kind: 'invalid',
      message,
    };
  }

  return {
    kind: 'ready',
    message: '추출 요청을 보낼 수 있습니다.',
  };
}

/** 추출 진행률 문구를 만든다. 값을 모르면 숫자를 만들지 않고 null을 돌려준다. */
export function createProgressLabel(job: {
  /** 화면 표시 상태. 요청 내역은 자막 작업의 상태도 넘긴다. */
  displayStatus: DownloadDisplayStatus | SubtitleDisplayStatus;
  /** 서버가 확인한 진행률. */
  progress: number | null;
}) {
  if (job.progress === null) {
    return null;
  }

  // 다 받은 뒤에도 합치기·변환·업로드가 남아 있어 100%로 멈춘 것처럼 보이지 않게 한다.
  if (job.displayStatus === 'processing' && job.progress === 100) {
    return '마무리 중';
  }

  return `${job.progress}%`;
}

/** terminal 상태인지 확인한다. */
export function isTerminalStatus(status: DownloadDisplayStatus) {
  return status === 'completed' || status === 'failed' || status === 'expired';
}

/** 지원 YouTube URL인지 확인한다. */
export function isSupportedYoutubeUrl(value: string) {
  try {
    /** URL parser를 통과한 사용자 입력 URL. */
    const url = new URL(value);
    /** host 정규화 값. */
    const host = url.hostname.toLowerCase();

    if (host === 'youtu.be') {
      return YOUTUBE_VIDEO_ID_PATTERN.test(
        url.pathname.split('/').filter(Boolean)[0] ?? '',
      );
    }

    if (YOUTUBE_HOSTS.has(host)) {
      if (url.pathname === '/watch') {
        return YOUTUBE_VIDEO_ID_PATTERN.test(url.searchParams.get('v') ?? '');
      }

      if (YOUTUBE_ID_PATH_PATTERN.test(url.pathname)) {
        return YOUTUBE_VIDEO_ID_PATTERN.test(
          url.pathname.split('/').filter(Boolean)[1] ?? '',
        );
      }
    }
  } catch {
    return false;
  }

  return false;
}
