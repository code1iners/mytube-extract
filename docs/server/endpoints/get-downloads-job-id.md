# `GET /downloads/:jobId`

- method/path: `GET /downloads/:jobId`
- source file: `apps/api/src/downloads/downloads.controller.ts`
- request path:

| field | required | value |
| --- | --- | --- |
| `jobId` | yes | `ExtractionJob.id` |

- success response: `POST /downloads`와 같은 job snapshot. `sourceUrl`은 저장된 `videoId`에서 만든 query-free YouTube 원본 링크이고, `title`은 요청이 처음 확보한 원본 영상 제목 또는 `null`이다.
- `progress`는 추출 진행률이다. 원본 영상을 지금까지 받은 양을 전체 크기에 대한 비율로 나타낸 0~100 정수이며, 합치기·변환·업로드는 들어가지 않는다.

| `displayStatus` | `progress` | 뜻 |
| --- | --- | --- |
| `queued` | `0` | 대기 중을 나타내는 고정값. 아직 받은 양은 없다. |
| `processing` | `null` | 아직 받기 전이거나 전체 크기를 모름. 추정값을 만들지 않는다. |
| `processing` | `0`~`99` | 실제로 받은 비율 |
| `processing` | `100` | 다 받았고 합치기·변환·업로드로 마무리 중. 완료가 아니다. |
| `completed` | `100` | 완료 |
| `failed`, `expired` | `null` | 진행률 없음 |

- 처리 중 값은 최소 2초 간격으로 갱신된다. 한 시도 안에서는 줄지 않지만, 재시도나 client fallback으로 다시 받으면 `null`로 돌아간 뒤 새로 센다.
- error response: 알 수 없는 `jobId`는 `404`.
- 접근 조건: 인증 없음. API CORS allowlist 적용.
- side effect: 없음. `ExtractionJob`과 연결된 asset 상태를 읽는다.
- 구현 경계: 완료 asset이 없거나 만료되면 `displayStatus: "expired"`를 반환하지만 요청에 저장된 `title`과 `sourceUrl`은 유지한다. asset row 정리는 `ExtractionJob` row와 요청 제목을 삭제하지 않는다.
- 검증: `pnpm --filter api run test`, `pnpm --filter api run test:e2e`
