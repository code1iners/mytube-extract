/** 다운로드 전에 받을 트랙과 크기를 알리는 줄의 머리말. */
const PLAN_LINE_PREFIX = 'MYTUBE_PLAN ';

/** 받은 byte와 전체 byte를 알리는 줄의 머리말. */
const PROGRESS_LINE_PREFIX = 'MYTUBE_PROGRESS ';

/** 모든 트랙을 다 받았음을 뜻하는 추출 진행률. */
export const DOWNLOAD_FINISHED_PROGRESS = 100;

/** 진행률 줄이 나오는 최소 간격(초). */
const PROGRESS_LINE_INTERVAL_SECONDS = 1;

/**
 * 진행률을 한 줄씩 읽을 수 있게 하는 yt-dlp 옵션.
 * `print`는 일반 출력을 끄므로 `quiet: false`(`--no-quiet`)로 실패 진단 출력을 지킨다.
 */
export const YOUTUBE_DL_PROGRESS_OPTIONS = {
  newline: true,
  print: `before_dl:${PLAN_LINE_PREFIX}%(requested_formats.:.{format_id,filesize,filesize_approx})j`,
  progressDelta: PROGRESS_LINE_INTERVAL_SECONDS,
  progressTemplate: `download:${PROGRESS_LINE_PREFIX}[%(progress.{status,downloaded_bytes,total_bytes,total_bytes_estimate})j,%(info.{format_id,filesize,filesize_approx})j]`,
  quiet: false,
};

/** yt-dlp가 알려 주는 format의 식별자와 크기. */
type FormatSize = {
  /** format 식별자. */
  format_id?: string;
  /** 정확한 파일 크기. */
  filesize?: number;
  /** 추정 파일 크기. */
  filesize_approx?: number;
};

/** yt-dlp가 알려 주는 트랙 하나의 전송 상태. */
type TransferStatus = {
  /** 전송 단계. 이미 받아 둔 트랙도 `finished`로 온다. */
  status?: string;
  /** 지금까지 받은 byte. */
  downloaded_bytes?: number;
  /** 정확한 전체 byte. */
  total_bytes?: number;
  /** 조각으로 나뉜 다운로드의 추정 전체 byte. */
  total_bytes_estimate?: number;
};

/** 합산에 쓰는 트랙 하나의 상태. */
type TrackState = {
  /** 지금까지 받은 byte. */
  downloadedBytes: number;
  /** 트랙을 다 받았는지 여부. */
  finished: boolean;
  /** 전체 byte. 알 수 없으면 null. */
  totalBytes: number | null;
};

/** 진행률을 읽으려고 추가로 출력시킨 줄인지 확인한다. */
export function isYoutubeDlProgressLine(line: string) {
  return (
    line.startsWith(PLAN_LINE_PREFIX) || line.startsWith(PROGRESS_LINE_PREFIX)
  );
}

/** yt-dlp 한 번의 실행 출력을 한 줄씩 받아 추출 진행률을 계산하는 함수를 만든다. */
export function createYoutubeDlProgressReader(
  onProgress: (progress: number) => void,
) {
  /** format ID별 트랙 상태. 계획을 받기 전에는 null이다. */
  let tracks: Map<string, TrackState> | null = null;
  /** 마지막으로 알린 진행률. */
  let reportedProgress = -1;

  /** 계획 줄로 이번 실행에서 받을 트랙을 정한다. */
  function readPlan(formats: FormatSize[]) {
    tracks = new Map(
      formats.map((format) => [
        String(format.format_id),
        {
          downloadedBytes: 0,
          finished: false,
          totalBytes: pickSize(format.filesize, format.filesize_approx),
        },
      ]),
    );
  }

  /** 진행률 줄을 트랙 상태에 반영하고 늘어난 값만 알린다. */
  function readProgress(transfer: TransferStatus, format: FormatSize) {
    // 트랙 구성을 모르면 한 트랙의 끝을 전체의 끝으로 잘못 알릴 수 있다.
    if (!tracks) {
      return;
    }

    /** 트랙을 다 받았는지 여부. */
    const finished = transfer.status === 'finished';
    /** 실제 응답 크기를 먼저 쓰고, 없으면 추정값을 쓴 전체 byte. */
    const totalBytes = pickSize(
      transfer.total_bytes,
      format.filesize,
      transfer.total_bytes_estimate,
      format.filesize_approx,
    );

    // 분리되지 않은 단일 파일은 계획이 비어 있어 여기서 처음 추가된다.
    tracks.set(String(format.format_id), {
      downloadedBytes: transfer.downloaded_bytes ?? 0,
      finished,
      totalBytes,
    });

    /** 모든 트랙을 합친 진행률. */
    const progress = calculateProgress([...tracks.values()]);

    if (progress !== null && progress > reportedProgress) {
      reportedProgress = progress;
      onProgress(progress);
    }
  }

  return (line: string) => {
    if (line.startsWith(PLAN_LINE_PREFIX)) {
      /** 트랙별 크기 목록. */
      const formats = parseJson<FormatSize[]>(
        line.slice(PLAN_LINE_PREFIX.length),
      );

      if (Array.isArray(formats)) {
        readPlan(formats);
      }
    } else if (line.startsWith(PROGRESS_LINE_PREFIX)) {
      /** 나란히 출력된 전송 상태와 format 정보. */
      const payload = parseJson<[TransferStatus, FormatSize]>(
        line.slice(PROGRESS_LINE_PREFIX.length),
      );

      if (payload?.length === 2) {
        readProgress(...payload);
      }
    }
  };
}

/** 트랙 합계로 진행률을 계산한다. 전체 크기를 모르면 null이다. */
function calculateProgress(tracks: TrackState[]) {
  if (tracks.every((track) => track.finished)) {
    return DOWNLOAD_FINISHED_PROGRESS;
  }

  /** 모든 트랙에서 받은 byte. */
  let downloadedBytes = 0;
  /** 모든 트랙의 전체 byte. */
  let totalBytes = 0;

  for (const track of tracks) {
    if (track.totalBytes === null) {
      return null;
    }

    downloadedBytes += track.finished
      ? track.totalBytes
      : Math.min(track.downloadedBytes, track.totalBytes);
    totalBytes += track.totalBytes;
  }

  // 100은 모든 트랙을 다 받았다는 뜻이라 마지막 완료 신호 전에는 쓰지 않는다.
  return Math.min(99, Math.floor((downloadedBytes / totalBytes) * 100));
}

/** 후보 중 처음으로 쓸 수 있는 byte 크기를 고른다. */
function pickSize(...candidates: Array<number | undefined>) {
  return (
    candidates.find(
      (size): size is number =>
        typeof size === 'number' && Number.isFinite(size) && size > 0,
    ) ?? null
  );
}

/** 잘린 줄처럼 JSON이 아닌 출력이면 null을 돌려준다. */
function parseJson<T>(value: string) {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}
