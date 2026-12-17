import { type JobProgress } from '../domain/download-job/job-progress';

/** 진행 테두리를 두를 썸네일의 크기. 화면마다 썸네일 폭이 달라 테두리 경로를 그 폭에 맞춰 그린다. */
export type ProgressBorderShape = {
  /** 썸네일 폭(CSS px). 높이는 16:9로 정한다. */
  width: number;
  /** 썸네일 모서리 반지름(CSS px). */
  radius: number;
};

/** 화면별 썸네일 크기. `style.css`의 `.stage`, `.search-row`, `.recent-row` 썸네일 폭·모서리와 같아야 한다. */
export const PROGRESS_BORDER_SHAPES = {
  recent: { radius: 8, width: 96 },
  search: { radius: 8, width: 112 },
  stage: { radius: 12, width: 328 },
} as const satisfies Record<string, ProgressBorderShape>;

/** 테두리 선 굵기(px). */
const BORDER_STROKE = 3;
/** 썸네일 가장자리와 테두리 사이의 틈(px). 테두리는 썸네일 바깥에 놓인다. */
const BORDER_GAP = 2;
/** 썸네일 가장자리에서 테두리 바깥 끝까지의 거리(px). 이 거리만큼 썸네일 밖으로 나온다. */
const BORDER_EXTENT = BORDER_GAP + BORDER_STROKE;

/** 위쪽 가운데에서 시작해 시계 방향으로 한 바퀴 도는 둥근 사각형 경로를 만든다. 길이를 100으로 정규화해 쓰므로 찬 비율을 그대로 dash 길이로 쓴다. */
function buildBorderPath(shape: ProgressBorderShape): { /** 경로 `d` 값. */ path: string; /** SVG 폭(px). */ width: number; /** SVG 높이(px). */ height: number } {
  /** 썸네일 높이. */
  const thumbHeight = (shape.width * 9) / 16;
  /** SVG 폭. 썸네일 좌우로 테두리 바깥 끝만큼 더한다. */
  const width = shape.width + BORDER_EXTENT * 2;
  /** SVG 높이. 썸네일 상하로 테두리 바깥 끝만큼 더한다. */
  const height = thumbHeight + BORDER_EXTENT * 2;
  /** 선 중심이 지나는 사각형의 바깥 여백. */
  const inset = BORDER_STROKE / 2;
  /** 선 중심 경로의 모서리 반지름. 썸네일 모서리를 틈과 선 반 굵기만큼 바깥으로 키운다. */
  const radius = shape.radius + BORDER_GAP + BORDER_STROKE / 2;
  /** 선 중심 사각형의 왼쪽 x. */
  const left = inset;
  /** 선 중심 사각형의 위쪽 y. */
  const top = inset;
  /** 선 중심 사각형의 오른쪽 x. */
  const right = width - inset;
  /** 선 중심 사각형의 아래쪽 y. */
  const bottom = height - inset;

  /** 경로 명령. 위쪽 가운데 → 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래 → 왼쪽 위 → 위쪽 가운데. */
  const path = [
    `M${width / 2} ${top}`,
    `H${right - radius}`,
    `A${radius} ${radius} 0 0 1 ${right} ${top + radius}`,
    `V${bottom - radius}`,
    `A${radius} ${radius} 0 0 1 ${right - radius} ${bottom}`,
    `H${left + radius}`,
    `A${radius} ${radius} 0 0 1 ${left} ${bottom - radius}`,
    `V${top + radius}`,
    `A${radius} ${radius} 0 0 1 ${left + radius} ${top}`,
    `H${width / 2}`,
    'Z',
  ].join('');

  return { height, path, width };
}

/**
 * 썸네일 바깥을 두르는 진행 테두리. 무대, 검색 결과, 최근 요청 화면이 같은 컴포넌트를 쓴다.
 * 부모는 썸네일과 같은 크기의 `position: relative` 상자여야 한다. 값을 모르는 동안은 짧은 선이 돌고,
 * 값이 있으면 위쪽 가운데에서 시계 방향으로 찬다. 테두리가 없는 상태에서는 아무것도 그리지 않는다.
 */
export function ProgressBorder(props: {
  /** 진행 표시. */
  progress: JobProgress;
  /** 진행률의 접근 가능한 이름. 어느 영상의 진행인지 알 수 있게 쓴다. */
  name: string;
  /** 두를 썸네일의 크기. */
  shape: ProgressBorderShape;
}) {
  /** 테두리 모양. */
  const border = props.progress.border;

  if (border.kind === 'none') {
    return null;
  }

  /** 경로와 SVG 크기. */
  const geometry = buildBorderPath(props.shape);

  // 값을 모르면 aria-valuenow를 빼 진행률 불명(indeterminate)으로 전한다. 상태 글자는 valuetext가 맡는다.
  return <span
    aria-label={props.name}
    aria-valuemax={100}
    aria-valuemin={0}
    aria-valuenow={border.kind === 'filled' ? border.percent : undefined}
    aria-valuetext={border.kind === 'running' ? props.progress.label ?? undefined : undefined}
    className="progress-border"
    data-progress={border.kind}
    role="progressbar"
  >
    <svg aria-hidden="true" focusable="false" height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`} width={geometry.width}>
      <path className="progress-border__track" d={geometry.path} pathLength={100} />
      {border.kind === 'filled'
        ? <path className="progress-border__fill" d={geometry.path} data-empty={border.percent === 0 || undefined} pathLength={100} style={{ strokeDasharray: `${border.percent} 100` }} />
        : <path className="progress-border__run" d={geometry.path} pathLength={100} />}
    </svg>
  </span>;
}
