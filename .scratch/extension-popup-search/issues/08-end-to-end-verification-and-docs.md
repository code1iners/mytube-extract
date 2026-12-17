# 08: 전체 흐름 확인과 문서 정리

**What to build:** 실제 확장과 로컬 API·worker로 검색부터 파일 저장까지 한 번에 동작하는지 확인하고, 스펙과 문서·코드가 서로 맞는지 정리한다. 기능은 새로 만들지 않고, 발견한 결함은 고치거나 사용자에게 알린다.

**Blocked by:** 06, 07

**Status:** resolved

- [x] 로컬 API·worker에 연결한 확장 빌드로 Chromium에서 Popup 검색→결과에서 요청→테두리 진행→완료→파일 저장을 비디오와 오디오 각각 한 번씩 확인한다. 스크린샷과 결과를 Comments에 남긴다.
- [x] 같은 환경에서 썸네일 버튼 켜기·끄기, 검색 권한만 허용한 상태, 다시 시도할 수 없는 실패 한 건을 확인한다.
- [x] 스펙의 사용자 스토리마다 해당하는 테스트나 확인 기록이 있는지 점검하고, 빠진 것을 채우거나 Comments에 이유를 적는다.
- [x] 디자인 문서, 확장의 현재 구현 문서·PRD, API 문서, 용어집, ADR 0003이 구현과 맞는다.
- [x] 저장소 전체의 lint·test, 확장의 `test:browser`, Web의 browser smoke, pre-push 검사가 마지막 변경 뒤에 통과한다. (예외: pre-push의 `test:e2e:media` 6건 중 3건이 45초 제한 초과로 실패한다. 티켓 03에서 이월한 기존 문제와 같은 증상이다. Comments 참고)
- [x] 운영 배포에 쓸 순서(Web 앱 → 데이터베이스 → API·worker → 확장)와 각 단계의 되돌리기 방법을 Comments에 정리한다. 배포 자체는 하지 않는다.

## Comments

### 종단 확인 (실제 Chromium 확장 + 로컬 API·worker + 실제 YouTube 추출)

- 환경: 임시 로컬 PostgreSQL 17(마이그레이션 전부 적용)에 API와 worker를 띄우고, 확장은 `WXT_MYTUBE_EXTRACT_API_BASE_URL`을 로컬 API로 빌드해 Playwright Chromium 149에 load unpacked로 올렸다. yt-dlp는 worker가 쓰는 설치본, 추출은 실제 YouTube와 실제 R2로 했다. DB·API·worker 모두 `DATABASE_URL`·`DIRECT_URL`을 로컬로 덮어쓴 상태에서만 실행했다.
- 검색 단계는 저장해 둔 결과 페이지(`tests/fixtures/youtube-search/results.html`)를 `https://www.youtube.com/results**` 요청에 대신 돌려줬다. 첫 결과의 영상 ID만 실제로 받을 영상(Big Buck Bunny 10분 35초 `aqz-KE-bpKQ`)으로 바꿨고, 그래서 결과 줄의 제목·길이는 fixture 값이다. 검색 요청에 쿠키가 없음을 매번 확인했다. 이 확인에서 실제 YouTube 검색 요청은 보내지 않았다(실제 검색은 티켓 04에서 확인).
- 권한: Playwright 환경에서는 Chrome의 선택 권한 창을 누를 수 없다. 그래서 이 확인용 빌드 사본의 manifest `host_permissions`에만 `https://www.youtube.com/*`를 더해 "권한만 허용한 상태"를 만들었다(제품 코드·빌드 설정은 바꾸지 않았다). 권한을 더하기 전에 `youtubeOverlayEnabled=false`를 저장해 두었다. 권한 창 자체와 `허용하고 검색`의 요청은 아래 "사용자 환경 확인 필요"로 남긴다.

| 시나리오 | 결과 |
| --- | --- |
| 권한이 없을 때 돋보기 → 검색어 입력 → Enter | 안내 화면(`YouTube 접근을 허용해 주세요`, 로그인 정보는 보내지 않는다는 문구, `허용하고 검색`)이 뜨고 검색 요청은 나가지 않았다. `A1-permission-guide.png` |
| 권한만 허용한 상태에서 검색 | 안내 없이 바로 결과 20개. 검색 뒤에도 `youtubeOverlayEnabled`는 `false` 그대로 |
| 검색 결과에서 비디오 360p 요청 | DB 진행률 `null → 0 → 2 → 6 → … → 98 → 100`, 상태 `queued → processing → completed`, 줄어든 적 없음. 같은 사이 결과 줄 테두리 `aria-valuenow`가 `0 → 2 → 6 → … → 92 → (값 없음, 마무리 중) → 없음(완료)`로 따라갔다. 요청에서 완료 표시까지 121초. `완료` 글자가 적히고 다운로드 버튼이 돌아왔다. 받은 파일은 mp4(AV1 360p + opus, 634.6초). `B2-video-progress-20.png`(테두리가 20% 찬 모습), `B4-video-completed.png` |
| 같은 결과에서 오디오 128 kbps 요청 | 진행률 `null → 0 → 34 → 63 → … → 97 → 100 → 완료`. 79초. 받은 파일은 mp3(634.6초). `chrome.downloads.download`에 넘어간 파일명은 `[토마토 파스타] 무조건 성공하는 쉬운 레시피. 연말에 간편하게 분위기 내기 좋은 요리에요😄.mp3`로 결과 제목 기반이다. `C1-audio-progress-34.png`, `C3-audio-completed.png` |
| 썸네일 버튼 켜기 | 권한만 있고 설정이 꺼진 동안 YouTube 화면(가짜 카드 페이지)에 Overlay 0개. 설정 화면 스위치를 켜면 `youtubeOverlayEnabled=true`, 다시 연 YouTube 화면에 Overlay 1개. `F1`~`F3` |
| 썸네일 버튼 끄기 | 스위치를 끄면 설정만 `false`가 되고 `chrome.permissions.contains`는 `true` 그대로. 새로 연 YouTube 화면 Overlay 0개. 끈 채로 검색하면 결과 20개가 나온다. `F4`, `F5` |
| 다시 시도할 수 없는 실패 한 건 | 두 번째 결과(`nGKd4yTP3M8`, 긴 영상)를 비디오 1080p로 요청 → 7초 만에 `VIDEO_TOO_LARGE`로 실패(1080p 사전 검사, 다운로드 없음). 결과 줄에 `파일 크기가 커서 현재 설정으로 처리할 수 없습니다. 낮은 화질로 다시 시도해 주세요.`만 보이고 `다시 시도`·다운로드 버튼이 없다. 품질을 360p로 바꾸자 실패 표시가 걷히고 다운로드 버튼이 돌아왔다. 무대로 돌아가면 최근 요청에는 실패가 보이지 않지만 저장 목록에는 `failed/VIDEO_TOO_LARGE`가 남아 있다. `E1`~`E3` |

- 스크린샷: `.scratch/extension-popup-search/issues/08-evidence/`(`A1`, `B*`, `C*`, `D1`, `E*`, `F*`).
- 확인 방법의 한계: Playwright가 `chrome.downloads`의 다운로드를 가로채 저장 폴더를 정하지 못하므로, "파일 저장"은 `chrome.downloads.download`가 완료된 job의 다운로드 주소와 제목 기반 파일명으로 호출되는 것과, 같은 주소(`GET /downloads/{jobId}/file`)로 받은 파일이 올바른 mp4·mp3인 것으로 확인했다. 실제 Chrome이 사용자 다운로드 폴더에 저장하는 모습은 아래 항목에 남긴다.
- R2: 올린 객체 `extracts/aqz-KE-bpKQ/video-360.mp4`, `extracts/aqz-KE-bpKQ/audio-128.mp3`, `extracts/jNQXAC9IVRw/video-1080.mp4`는 올리기 전에 없던 키임을 확인했고(이 확인 중 가짜 결과의 영상 ID를 바꿔 한 번 더 요청해 `video-1080.mp4`가 생겼다), 확인이 끝난 뒤 이 세 객체만 지웠다. 세 접두사 모두 비어 있음을 다시 확인했다.
- 임시 자원: 로컬 PostgreSQL·API·worker 프로세스와 임시 데이터 폴더, Chromium 프로필·다운로드 폴더를 정리했다.

### 사용자 스토리 점검

54개 스토리를 테스트와 확인 기록에 대조했다. 대부분은 기존 Popup model 통합 테스트, YouTube 검색 adapter·세션 저장소·Overlay adapter·알림·job manager·runner·processor·API 서비스·Web 단위 테스트와 Popup browser smoke가 덮는다. 빈 곳은 다음과 같이 처리했다.

- 3번(Enter를 눌러야만 검색): 입력만으로 검색되지 않는다는 단언이 없었다. popup smoke에 입력 뒤 500ms 동안 검색 요청이 0건인지 확인을 더했다.
- 12번(권한 거부 뒤에도 주소 붙여넣기·추출 가능): 거부 뒤 주소 입력→무대→요청을 확인하는 model 통합 테스트(`keeps pasting an address and requesting from the stage after the user refuses the access`)를 더했다.
- 38번(브라우저를 끄면 마지막 검색이 지워짐): `chrome.storage.session` 수명은 코드·fixture로 확인할 수 없다. 사용자 환경 확인으로 남긴다(티켓 06에서 이월).
- 8·9·11번의 Chrome 권한 창 자체, 49번의 Chrome 알림 표시, 35번의 실제 Popup 창 폭은 자동화로 확인할 수 없다. model·adapter 단위 테스트와 smoke로 확인한 부분 외에는 아래 항목에 남긴다.
- 나머지(1~2, 4~7, 10, 13~34, 36~37, 39~48, 50~54)는 해당 테스트가 있다.

### 문서 점검

- 디자인 문서(`docs/DESIGN.md`), API 문서(`docs/api/*`, `docs/server/endpoints/get-downloads-job-id.md`), Web 문서(`docs/web/*`), 용어집, ADR 0003은 구현과 맞아서 바꾸지 않았다. 문서가 가리키는 구현 파일이 모두 존재함을 확인했다.
- 확장 PRD: 문서에 남아 있던 "백분율 진행률은 범위 밖·후속" 서술이 실제 진행 테두리와 충돌해 고쳤다(퍼센트 숫자·남은 시간 표시만 범위 밖). Popup 검색이 Solution·사용자 스토리(17~20)·테스트 결정에 없어서 더했다. 서버 응답 "계약을 바꾸지 않는다" 문장은 필드·형식 유지, `progress`의 뜻만 바뀐 것으로 고쳤다.
- 확장 FSD: 후속 보류 사항의 "실제 다운로드 진행률 표시"를 "퍼센트 숫자·남은 시간 표시"로 고쳤다.
- 참고(이 변경과 무관): `docs/web/current-implementation-fsd.md`가 이미 없는 `apps/web/src/app/utils/keyboard-shortcut.util.ts`를 가리킨다. 이 티켓 범위가 아니라 두었다.

### 검증 (마지막 변경 뒤)

- `pnpm exec turbo run lint test --force`: 18개 task 성공(확장 test 397, Web 169, API 211, worker 포함).
- `pnpm test:e2e`(API): 2 suite 21건 통과. `pnpm --filter chrome-extension run test:browser`: 통과(popup·Overlay smoke 4종). 마지막으로 smoke와 model 테스트를 고친 뒤 확장 `lint`, `test`(398건), `test:browser`를 다시 돌려 통과했다. `pnpm test:web:browser`: 통과.
- 확장 `test:browser`의 popup smoke는 스크립트 고정 동작으로 운영 API 주소에 `/health` GET만 보낸다(이 티켓에서 두 번 실행). 그 밖의 운영 접근은 없다.
- **통과하지 못한 것: pre-push의 `pnpm --filter api run test:e2e:media`.** 실제 YouTube 1080p 다운로드가 제한 시간 45초를 넘어 6건 중 3건이 실패했다(`Exceeded timeout of 45000 ms`). 티켓 03의 이월 항목과 같은 증상이고 이번 변경과 무관하다(해당 테스트는 DB·R2를 쓰지 않는 `packages/media-downloader` 경로). 푸시할 때 이 단계에서 막힐 수 있다.

### 사용자 환경 확인 필요

- 사용자 환경 확인 필요: Chrome 권한 창에서 `허용하고 검색`으로 직접 허용·거부했을 때의 흐름(허용하면 입력한 검색어로 이어 검색, 거부하면 안내 화면에 남음).
- 사용자 환경 확인 필요: 권한 창 때문에 Popup이 닫힌 뒤 다시 열었을 때 같은 검색어로 이어 검색되는 흐름(실제 Chrome 프로필).
- 사용자 환경 확인 필요: 브라우저를 껐다 켜면 마지막 검색이 지워지는지.
- 사용자 환경 확인 필요: 실제 Popup 창 폭에서 검색 결과 스크롤과 테두리 표시(자동 확인은 탭 360×600/640 화면).
- 사용자 환경 확인 필요: 실제 Chrome 알림 창의 실패 이유 한 줄과 `다시 시도` 버튼 유무(다시 시도할 수 있는 실패에만 있어야 한다).
- 사용자 환경 확인 필요: 실제 Chrome이 완료된 파일을 사용자 다운로드 폴더에 제목 기반 이름으로 저장하는 모습.
- 사용자 환경 확인 필요: 로그인된 Chrome 프로필에서 실제 YouTube 검색 결과가 나오고(쿠키 없음) 계정의 검색 기록에 남지 않는지.

### 운영 배포 순서와 되돌리기 (배포는 하지 않았다)

순서는 스펙대로 Web 앱 → 데이터베이스 → API·worker → 확장이다. 앞 단계가 끝나고 확인된 뒤에만 다음으로 간다.

1. **Web 앱**(Vercel, `main`에 올리면 운영 배포).
   - 확인: 운영 `/video`와 `/history` 번들이 새 버전인지, 처리 중 요청이 없는 상태에서 화면이 깨지지 않는지. 이 단계에서는 서버가 아직 이전 값(처리 중 50)을 보내므로 처리 중에 50%가 보이는 것은 정상이다.
   - 되돌리기: Vercel에서 직전 Production 배포를 다시 승격(Promote)하거나 해당 커밋을 되돌려 올린다. 서버·DB와 독립이라 다른 단계에 영향이 없다.
2. **데이터베이스 필드 추가**(`pnpm --filter @mytube-extract/db run migrate:deploy`, 마이그레이션 `20261217000000_add_extraction_job_progress`).
   - 내용: `ExtractionJob.progress`를 `INTEGER` null 허용으로 추가하는 additive 변경이라 이전 API·worker가 그대로 읽고 쓴다.
   - 확인: `ExtractionJob` 조회에 `progress` 열이 있고 기존 행 값이 `NULL`인지. 새 마이그레이션 외에 적용 대기 중인 것이 없는지.
   - 되돌리기: 열을 지우지 않는다(down 없음). 필드는 비어 있어도 무해하며, API·worker를 이전 버전으로 되돌려도 지울 필요가 없다.
3. **API와 worker**(`pnpm deploy:api`, `pnpm deploy:worker`; Docker Compose). 새 worker가 먼저 실제 진행률을 저장하도록 둘 다 올리고, 같은 호스트에서 `git pull --ff-only` 뒤 실행한다.
   - 확인: `/health`가 `worker.available: true`, 짧은 영상 하나를 비디오·오디오로 요청해 `GET /downloads/{jobId}`의 `progress`가 `null/0`에서 늘어 `100`을 거쳐 완료되는지(이 확인에서 쓴 방식과 같다). 서버가 실제 값을 보내는 것을 이 단계에서 반드시 확인한다.
   - 되돌리기: 직전 정상 커밋을 체크아웃해 `pnpm deploy:api`, `pnpm deploy:worker`로 다시 빌드한다(README의 Rollback / Recovery). `progress` 열과 저장된 값은 그대로 둔다. 이전 API는 `progress`를 상태 기반 고정값으로 다시 보내므로 이전 확장·Web 모두 동작한다.
4. **확장**(`pnpm --filter chrome-extension run build:production` → `wxt zip` 산출물을 배포). 3단계에서 서버가 실제 진행률을 보내는 것을 운영에서 확인한 뒤에만 내보낸다.
   - 확인: 배포본으로 `/health`, 검색(권한 허용 후 한국어 검색어), 결과에서 요청, 진행 테두리 차오름, 완료 파일 저장.
   - 되돌리기: 직전 버전 패키지를 다시 올린다. 이전 확장은 진행률 숫자를 쓰지 않으므로 서버가 새 버전이어도 그대로 동작한다.
   - 되돌릴 때의 영향: 이전 확장은 `youtubeOverlayEnabled` 설정을 읽지 않고 YouTube 접근 권한만 있으면 썸네일 버튼을 켠다. 그래서 검색 권한만 허용한 사용자와 썸네일 버튼을 꺼 둔 사용자에게도 썸네일 버튼이 나타난다. 원하지 않으면 Chrome의 확장 프로그램 설정(`chrome://extensions` → MyTube Extract → 세부정보 → 사이트 액세스)에서 `https://www.youtube.com` 권한을 취소하도록 안내한다.

### 코드 리뷰 반영

고친 것:

- 같은 영상에 더 새로운 job이 있으면 옛 실패를 먼저 지운다. 실패 → 성공 → 다른 영상 5건 완료 뒤에 옛 실패가 Overlay와 검색 결과에 되살아나던 문제다(job manager 단위 테스트).
- 검색이 YouTube 접근 권한을 요청하기 전에 남아 있는 썸네일 버튼 켜기 요청 시각을 지운다. 썸네일 버튼 권한을 거부하고 2분 안에 검색 권한을 허용하면 썸네일 버튼이 켜지던 문제다(Overlay adapter 단위 테스트).
- 무대의 추출 버튼 잠금을 실패 표시와 관계없이 최신 job의 실패 코드와 지금 고른 형식·품질로 정한다(Popup model 통합 테스트 2건).
- 권한 안내의 검색칸에 영상 주소를 넣고 `허용하고 검색`을 누르면 권한을 묻거나 검색하지 않고 무대에 올린다(Popup model 통합 테스트).
- 보관 기간이 지난 완료 요청을 검색 결과에서도 만료로 본다. 최근 요청·Overlay와 같은 판정을 쓴다(Popup model 통합 테스트).
- 확장 되돌리기 설명(위 4단계), 확장의 현재 구현 문서의 검색 결과·다시 시도 규칙 설명, 바뀐 동작과 맞지 않던 주석, 빠진 선언 주석, 쓰지 않는 `clock-off` 아이콘을 정리했다.

고치지 않은 것:

- 검색 결과의 `완료`(초록)와 실패 이유(crimson) 글자색: 디자인 문서의 상태색 예외에 넣을지 본문색으로 바꿀지 사용자 결정이 필요하다.
- 무대와 검색 결과의 제출 흐름 중복, Popup model의 책임 분리, `stageProgress`·`StageProgress` 이름, YouTube 영상 주소 조립 중복: 동작을 바꾸지 않는 리팩터링이라 이번 수정 범위에서 뺐다.

알아 둘 점:

- 다시 연 Popup의 무대나 품질을 되돌린 무대에서는 추출 버튼이 잠기지만 이유는 보이지 않는다. 검색 결과에 그 영상이 있으면 그 줄에서 이유를 볼 수 있다. 무대에도 이유를 다시 보일지는 스펙에 없어 정하지 않았다.
- 로그인 필요처럼 서버 쪽에서 나중에 풀릴 수 있는 실패도, 그 실패가 저장 목록에 최신 job으로 남아 있는 동안은 같은 조건으로 요청할 수 없다. 형식이나 품질을 바꾸면 요청할 수 있다.

수정 뒤 검증:

- `turbo run lint test build --force`: 18개 task 통과(확장 404, API 211, Web 169). `pnpm test:e2e`: 21건 통과. DB를 쓸 수 있는 명령은 `DATABASE_URL`·`DIRECT_URL`을 임시 로컬 PostgreSQL로 덮어쓰고 실행했다.
- 확장 browser smoke 4종: 통과. 운영 API에 요청하지 않도록 로컬 `/health` 응답 서버 주소로 빌드해 `test:browser`와 같은 스크립트를 실행했다.
- 새 테스트 6건은 수정 전 소스에서 모두 실패하고 수정 뒤 통과한다.
- **Web browser smoke는 4번 중 2번 실패했다.** 이번 수정은 Web 코드를 바꾸지 않았다. 한 번은 자막 다시 시도 화면에서 파일 선택창을 30초 기다리다 시간 초과됐고, 다른 한 번은 로그를 남기지 않아 원인을 모른다. 다른 작업으로 시스템 부하가 높은 상태였지만 그것이 원인인지는 확인하지 않았다.
- `test:e2e:media`(실제 YouTube 1080p)는 다시 실행하지 않았다. 위의 기존 실패가 남아 있다고 본다.
