# MyTube Extract Chrome Extension 현재 구현 FSD

## 문서 기준

이 문서는 Chrome 확장 프로그램이 MyTube Extract API 서버를 소비하는 방식과 현재 MVP의 한계를 정리한다. API 서버 자체의 요청/응답 상세 계약은 `docs/server/endpoints/*`를 기준으로 하며, 여기서는 확장 프로그램의 화면, 상태, 설정, API 호출 조합을 다룬다.

## 현재 소스 상태

- 확장 프로그램 소스는 `apps/chrome-extension` workspace package가 소유한다.
- WXT가 Manifest V3 build output을 생성하며 source `manifest.json`은 두지 않는다.
- popup entrypoint는 `entrypoints/popup/index.html`과 `entrypoints/popup/main.tsx`가 소유한다.
- Popup과 YouTube 썸네일 Overlay를 함께 제공한다. 정적 `content_scripts`는 사용하지 않고, 사용자가 Popup에서 선택 Host Permission을 허용하고 썸네일 버튼 설정을 켠 뒤 Background가 `youtube-overlay.js` unlisted script를 주입한다.
- `entrypoints/background.ts`는 MV3 service worker로 permission 상태, YouTube 탭 주입, runtime message 검증, download job 생성·조회·자동 다운로드를 담당한다.
- React popup UI는 `src/app/popup-app.tsx`(아이콘은 `src/app/popup-icons.tsx`)가 소유하며, model snapshot에서 도출한 값만 그린다.
- `src/features/popup-download/popup-download-model.ts`는 popup 초기화, 형식·품질 저장/로드, 활성 탭 자동 읽기, YouTube URL 입력 검증, 무대 원본(`StageSource`)·진행 단계(`StagePhase`)·화면(`PopupView`) 도출, Background job bridge를 통한 제출, 최근 요청 행동, YouTube Overlay 권한 켜기·끄기 상태 전이를 담당한다.
- `src/domain/popup-state/`는 Popup 상태 문장과 무대 타입을, `src/domain/recent-request/`는 최근 요청 표시 상태·행동 도출을 담당한다.
- `src/adapters/chrome/`는 `chrome.storage`, `chrome.downloads`, `chrome.tabs`, `chrome.permissions` callback API를 Promise 기반 adapter로 감싼다.
- `src/adapters/youtube/youtube-search.ts`는 YouTube 검색 결과 페이지를 요청해 영상 목록으로 읽고(ADR 0003), `src/features/popup-download/popup-search.ts`는 검색 상태·권한 안내·늦은 응답 폐기·마지막 검색의 저장과 복원을 담당하고, `src/adapters/chrome/popup-search-session.ts`가 마지막 검색을 `chrome.storage.session`에 남긴다. 검색 화면은 `src/app/popup-search-view.tsx`가 그린다. API 서버와 Background는 검색에 관여하지 않는다.
- `src/features/youtube-overlay/`는 카드 URL·파일명·runtime message 계약, Shadow Root Overlay(형식 아이콘·품질 막대·카드 상태 배지)와 전역 Toast, 저장된 최근 요청으로 카드 상태를 고르는 tracker(`youtube-overlay-card-status.ts`)를 소유한다.
- `src/domain/download-options/`, `src/services/mytube-extract/`는 Chrome runtime 없이 테스트 가능한 YouTube URL 검증/정규화와 API URL 생성을 담당한다.
- `public/icon-*.png`는 WXT가 generated manifest icon으로 발견해 build output에 복사한다.
- `package.json`의 build script는 WXT production build 후 generated manifest/popup 정적 파일 참조와 permission을 검증하고, test script는 URL 검증, job API 매핑, storage key 호환성, job manager·popup 상태 전이를 검증한다.

## 목표 동작

### Popup 진입과 무대

- 사용자가 확장 아이콘을 누르면 활성 탭이 YouTube 영상이면 `main`(무대)으로 열린다. 영상 탭이 아니고 브라우저 세션에 마지막 검색이 남아 있으면 `search` 화면으로, 둘 다 아니면 붙여넣기 칸이 있는 `main`으로 열린다. `recent`·`search`·`settings`는 라우트가 아닌 Popup 내부 상태다.
- Popup은 열릴 때 활성 탭 URL과 제목을 한 번 읽는다. 지원 YouTube 주소이면 원본으로 지정하고 무대(`StageSource.kind = 'tab'`)에 16:9 썸네일과 제목을 올린다. 별도 현재 탭 버튼은 없다.
- 현재 탭이 YouTube가 아니면 무대 자리에 붙여넣기 칸(`empty`)을 보여 준다. 붙여넣기와 직접 입력은 같은 `sourceUrl` 갱신 경로를 쓰며, 유효하면 `pasted` 원본이 된다. YouTube 탭에서도 다른 주소를 붙여넣어 원본을 바꿀 수 있다.
- 붙여넣기 칸이 비어 있으면 입력칸 안에 붙여넣기 단축키 키캡(macOS `⌘` `V`, 그 밖 `Ctrl` `V`)을 장식으로 보이고, 입력이 시작되면 숨긴다.
- 지원하지 않는 주소(`invalid`)는 붙여넣기 칸을 오류 색으로 바꾸고 입력 주소와 이유 한 줄(`YouTube 영상 주소가 아니에요. 주소를 확인해 주세요.`)을 보여 준다. 지우기 버튼으로 칸을 비운다. 원본이 없거나 잘못되면 추출 버튼은 잠긴다.
- 썸네일은 영상 ID로 만든 YouTube 이미지 주소를 쓰고, 불러오지 못하면 중립 배경과 비디오 아이콘으로 대체한다.
- 제목은 탭 제목에서 YouTube 접미사를 뗀 값이다. 붙여넣은 주소처럼 제목을 모르면 영상 ID를 보여 주고, 접수 후에는 API의 요청 영상 제목이 있으면 그것을 쓴다.

### 진행 단계

- 무대 진행 단계(`StagePhase`)는 무대 영상의 최신 job과 이번 Popup의 제출 결과에서 도출한다: `idle` → `checking`(서버 확인·제출) → `queued` → `processing` → `done`(약 1.8초 뒤 `idle`로 복귀), 실패는 `failed`(job 실패·서버가 거부한 접수, 서버 메시지 표시)와 `unreachable`(서버 연결 실패, 구름 아이콘과 `서버에 연결할 수 없어요`)로 구분한다. 다시 시도할 수 있는지는 실패 코드 하나의 규칙(`isRetryableDownloadFailure`)으로 정하며, 무대와 검색 결과, Chrome 알림이 함께 쓴다. 서버 연결 실패·업로드 실패·추출 실패·알 수 없음·실패 코드가 없는 접수 거부는 다시 시도할 수 있고, 파일이 너무 큼(`VIDEO_TOO_LARGE`)·YouTube 로그인 필요·선택한 품질 없음·잘못된 주소는 다시 시도할 수 없다.
- `checking`·`queued`·`processing`은 무대 썸네일 바깥의 진행 테두리로 보이고(위쪽 가운데에서 시계 방향, 퍼센트 숫자 없음), 썸네일을 덮지 않는다. 서버 확인·대기·값 없음·처리 중 100(마무리 중)은 짧은 선이 도는 모양이고, 처리 중 0~99는 서버가 알린 값만큼 찬 테두리다. 형식·품질·파일명 편집과 그 영상의 제출이 잠긴다. `done`은 테두리 없이 초록 체크 덮개, 실패는 어두운 덮개 위 crimson 아이콘과 오류 한 줄이다.
- 진행 표시는 job의 상태와 `progress` 하나에서 규칙 한 곳(`deriveJobProgress`)이 정하고, 무대(`stageProgress`)·검색 결과의 진행 중 요청(`busy.progress`)·최근 요청(`progress`)이 같은 값을 그린다. 상태별 표시는 아래 표와 같다. 값은 기존 폴링(2.5초)마다 저장되는 job에서 오므로 새 통신이 없고, Popup을 다시 열면 저장된 최근 값부터 보인다.

| job 상태 | `progress` | 테두리 | 상태 글자(최근 요청 화면) |
| --- | --- | --- | --- |
| 대기 | 0 | 도는 선 | `대기 중` |
| 처리 중 | `null` | 도는 선 | `대기 중` |
| 처리 중 | 0~99 | 값만큼 찬 테두리 | `받는 중` |
| 처리 중 | 100 | 도는 선 | `마무리 중` |
| 완료 | 100 | 없음 | `완료` |
| 실패·만료 | - | 없음 | 없음(만료는 `만료됨`) |

- 진행 테두리 컴포넌트는 무대·검색 결과·최근 요청 화면이 함께 쓴다. 새 값은 0.3초 ease-out으로 채우고, 줄어든 동작 설정에서는 채운 길이만 바로 바뀌며 도는 선은 멈춘 짧은 선이다. 테두리는 progressbar(이름 `추출 진행률`, 검색 결과·최근 요청은 영상 제목을 앞에 붙임)이고 값을 모르면 `aria-valuenow` 없이 전달한다.
- 다른 영상의 job 진행은 무대에 영향을 주지 않고 최근 요청 줄에만 반영한다. 여러 job을 독립적으로 추적하는 동작은 유지한다.
- Popup을 닫았다 열어도 같은 영상의 job이 진행 중이면 무대에 그 단계가 다시 보인다.
- 상태가 바뀔 때만 live region으로 `서버 확인 중`, `대기 중`, `받는 중`, `마무리 중`, `다운로드를 시작했어요`를 읽는다. 값만 자라는 동안은 문장이 같아 퍼센트마다 읽지 않는다. 오류 문장은 모두 한국어다.

| 무대 단계 | 추출 버튼 |
| --- | --- |
| 원본 없음·잘못됨 | 잠김(회색, 다운로드 아이콘) |
| `idle`·`done` | 빨강, 다운로드 아이콘, 이름 `추출 시작`. 그 영상의 최신 job이 다시 시도할 수 없는 실패이고 지금 고른 형식·품질이 그 job과 같으면 잠김 |
| `checking`·`queued`·`processing` | 잠김(회색 바탕), 다운로드 아이콘 그대로(회전 없음). 이름은 진행 상태 문장. 진행은 썸네일 테두리가 보인다 |
| `failed`·`unreachable`(다시 시도할 수 있는 실패) | 빨강, 다시 시도 아이콘, 이름 `다시 시도`(같은 조건 재제출) |
| `failed`(다시 시도할 수 없는 실패) | 잠김(이유 한 줄만 표시, 이름 `추출 시작`). 형식이나 품질을 바꾸면 실패 표시가 걷혀 다시 요청할 수 있고, 실패한 조건으로 되돌리면 이유 없이 다시 잠긴다. 진행 중에 검색 화면에서 이미 조건을 바꿨다면 이유만 보이고 잠기지 않는다. 파일명만 고쳐서는 풀리지 않는다. |

### 다운로드 모드

- 사용자는 형식 아이콘 두 칸(파형 = `오디오 MP3`, 필름 = `비디오 MP4`) 중 하나를 선택한다.
- 오디오 모드는 MyTube Extract API의 오디오 URL 다운로드 계약을 사용한다.
- 비디오 모드는 MyTube Extract API의 비디오 URL 다운로드 계약을 사용한다.

### 옵션 입력

- 공통 옵션:
  - 원본 URL `sourceUrl`(저장하지 않음)
  - 다운로드 파일명 `filename`(저장하지 않음, 영상별 값)
- 오디오 옵션:
  - 최대 오디오 비트레이트 `bitrate`: `128 / 192 / 320 kbps` 고정 선택지 중 하나. 기본값은 `192`.
- 비디오 옵션:
  - 최대 영상 높이 `resolution`: `360 / 720 / 1080p` 고정 선택지 중 하나. 기본값은 `720`.

`bitrate`, `resolution`은 YouTube 썸네일 Overlay와 같은 고정 선택지를 공유하며(`src/domain/download-options/quality-options.ts`), 임의의 숫자를 직접 입력할 수 없다. 품질은 높이가 다른 막대 세 개의 radiogroup이고, 각 막대 아래에 실제 값을 보이며, 선택한 값 이하의 막대를 채운다. 저장된 값이 고정 선택지를 벗어나면(과거 버전에서 저장된 값 포함) 해당 모드 기본값으로 대체한다. 형식·품질은 `chrome.storage`에 저장해 다음에 복원한다.

### 파일명

- 무대 아래 제목 줄이 파일명이다. 연필 버튼을 누르면 입력칸과 형식 확장자(`.mp3`/`.mp4`) 표시로 바뀌고, Enter 또는 체크 버튼으로 확정한다.
- 편집하지 않거나 빈 값으로 확정하면 영상 제목 기반으로 정리한 기본 이름(Overlay와 같은 규칙, 실패 시 영상 ID)을 쓴다. 입력 끝의 확장자는 중복되지 않게 떼고, 경로 구분자·제어 문자를 정리한다.
- 파일명은 저장하지 않는다. 원본 영상이 바뀌면 편집 값을 비운다.

API base URL은 `WXT_MYTUBE_EXTRACT_API_BASE_URL` 환경 변수로 정하며 popup에서 사용자 입력을 받지 않는다. 운영 값은 `https://mytube-extract-api.codeliners.cc`, 로컬 값은 `http://127.0.0.1:5011`만 사용한다. 기존 `WXT_MEDIA_NEST_API_BASE_URL`은 runtime fallback으로, `MYTUBE_EXTRACT_API_BASE_URL`과 `MEDIA_NEST_API_BASE_URL`은 `wxt.config.ts` host permission fallback으로만 지원한다.

### Download job 흐름

- Popup과 YouTube Overlay는 Background에 `POST /downloads` job 생성을 요청하고, 생성 직후 접수 상태를 받는다.
- Background의 job manager가 `GET /downloads/{jobId}`를 2.5초 간격으로 조회하고, 진행 중 job은 `chrome.storage.local` active record로 저장한다.
- Service worker가 재시작되면 active record를 즉시 다시 조회하고, 완료된 job만 `GET /downloads/{jobId}/file`을 `chrome.downloads.download()`로 시작한다.
- 저장 목록은 보이는 요청(대기·처리·완료·만료)과 실패한 요청을 따로 세어 각각 최대 5건 보관한다. 6번째 job이 추가되면 그 묶음에서 가장 오래된 완료·실패 job부터 제거하므로 실패가 보이는 요청의 자리를 차지하지 않는다. 대기·처리 중 job은 상한을 넘겨도 유지한다. 같은 영상에 더 새로운 job이 있는 옛 실패는 개수와 관계없이 먼저 지워, 새 job이 밀려난 뒤에도 옛 실패가 다시 나타나지 않는다. 실패 job은 저장하되 Popup에는 보이지 않고 썸네일 Overlay가 같은 저장 목록으로 표시한다.
- 실패 job의 데스크톱 알림은 실패 이유를 한 줄로 알린다. `다시 시도` 버튼은 다시 시도할 수 있는 실패에만 있고, 그 버튼은 같은 입력으로 다시 접수한다. 다시 시도할 수 없는 실패의 알림에는 버튼이 없고 재시도 입력도 저장하지 않는다.
- 서버가 `displayStatus: expired`를 반환하거나 완료 URL이 없으면 성공 다운로드로 처리하지 않고 실패 상태·재시도 경로로 표시한다.
- 확장 job 표현은 API 응답의 `sourceUrl`과 요청 영상 제목(`title`)을 보존하고, 영상 ID는 `sourceUrl`에서 도출한다. 이 값이 없는 예전 저장 job은 썸네일 대신 중립 배경과 형식 아이콘을 보여 준다.

### 최근 요청

- 추출 버튼 아래 최근 요청 줄은 최신 3건의 썸네일과 더보기 버튼을 보여 주고, 누르면 Popup 안의 `recent` 화면이 열린다. 기록이 없으면 줄을 숨기고, `recent` 화면에서 빈 상자 아이콘을 보여 준다.
- 실패한 요청은 줄과 `recent` 화면에 나오지 않는다. 줄의 썸네일에는 진행 테두리도 모서리 배지도 없고(접근 가능한 이름에만 `대기 중`·`받는 중`·`마무리 중`·`완료`·`만료됨`을 담는다), 만료는 흐린 썸네일이다.
- 목록 항목은 썸네일(진행 중이면 진행 테두리), 영상 제목, 형식 아이콘과 품질(화면에는 숫자만, 단위는 스크린리더용), 요청 시각, 상태 글자(`대기 중`·`받는 중`·`마무리 중`·`완료`·`만료됨`, 상태가 바뀔 때만 live region으로 읽힘), 행동 하나를 보여 준다. 모서리 배지와 상태 아이콘은 없다.
  - 완료: `다시 다운로드`. 보관 기간 안의 `downloadUrl`로 로컬 다운로드를 다시 시작한다.
  - 만료: `다시 요청`. job의 원본·형식·품질과 기본 파일명으로 알림 재시도와 같은 Background 제출 경로를 쓴다. 같은 영상의 job이 진행 중이면 잠긴다.
  - 대기·처리: 행동 없이 같은 자리를 비워 두고, 진행은 썸네일 테두리와 상태 글자가 보인다.
- 뒤로 버튼으로 무대 화면에 돌아간다.

### Popup 검색

- 헤더의 돋보기가 Popup 전체를 `search` 화면으로 바꾸고 검색칸에 포커스를 준다. 뒤로 버튼은 무대와 돋보기 포커스로 돌아간다. Enter를 눌렀을 때만 검색하고, 빈 검색어는 무시한다. 지우기 버튼은 검색칸만 비우고 보던 결과는 남긴다.
- 검색 상태(`PopupSearchState`)는 `idle` → (`permission`) → `loading` → `results`·`empty`·`network-failed`·`page-unreadable`이다. 새 검색을 시작하면 이전 검색의 늦은 응답은 버린다.
- `empty`는 `검색 결과가 없어요`와 `다른 검색어로 찾아보세요.`, `YouTube에서 검색` 링크를 보인다. `network-failed`는 `검색 결과를 가져오지 못했어요`와 `인터넷 연결을 확인하고 다시 시도해 주세요.`, `page-unreadable`은 같은 제목과 `잠시 후 다시 시도하거나 YouTube에서 검색해 주세요.`를 보이고, 둘 다 `다시 시도`(검색칸이 아니라 마지막으로 검색한 검색어로 다시 검색)와 `YouTube에서 검색`을 둔다. `YouTube에서 검색`은 같은 검색어의 YouTube 검색 페이지를 새 탭에 연다. 안내 화면에서도 검색칸의 영상 주소 입력과 뒤로 버튼은 그대로 쓸 수 있고, 안내 화면에는 형식·품질 칸을 보이지 않는다.
- 마지막 검색어와 결과(결과 없음·실패 포함)는 `chrome.storage.session`의 키 `popupSearch` 하나에 덮어쓴다. 검색 기록 목록은 없고 브라우저를 끄면 지워진다. 영상 주소를 검색칸에 넣어 무대로 올린 입력과 늦게 도착해 버린 응답은 저장하지 않는다. 저장하거나 읽지 못해도 검색은 계속된다.
- 복원: Popup을 열 때 저장된 검색이 있으면 검색 상태를 먼저 채운다. 결과가 저장돼 있으면 다시 검색하지 않고 그대로 보인다. 검색어만 저장돼 있으면(권한 창이나 검색 중에 Popup이 닫혔다) 권한이 있을 때 그 검색어로 검색하고, 권한이 없으면 권한 안내를 보인다. 활성 탭이 YouTube 영상이면 화면은 무대로 열리지만 돋보기를 누르면 같은 검색 상태가 보인다.
- YouTube 접근 권한이 없으면 검색하지 않고 안내를 먼저 보인다. `허용하고 검색`을 누를 때만 Chrome 권한을 요청하고, 허용되면 검색칸에 남은 검색어로 검색한다. 검색칸이 지원하는 영상 주소면 권한을 묻지 않고 그 영상을 무대에 올린다. 검색어는 검색을 제출할 때와 Chrome 권한을 요청하기 직전에 세션 저장소에 남긴다. 거부하면 안내에 남는다. 썸네일 버튼 설정은 바뀌지 않는다.
- 요청은 `https://www.youtube.com/results`에 한국어·한국 지역(`hl=ko`, `gl=KR`)과 일반 영상 필터(`sp`)를 붙이고, 쿠키를 보내지 않으며(`credentials: 'omit'`), 출처 헤더를 꾸미지 않는다. 15초 안에 답이 없으면 네트워크 실패다.
- 페이지의 초기 데이터(`ytInitialData`)를 JSON으로만 읽고 스크립트는 실행하지 않는다. 진행 중·예정 라이브, 쇼츠, 중복 영상은 빼고, 길이·조회수·올린 시기가 없으면 그 값만 비운다.
- 페이지가 결과 없음을 직접 알리거나 목록의 모든 항목이 제외한 영상일 때만 `empty`다. 비정상 응답, 다른 페이지로의 이동(동의·차단 확인), 예상과 다른 구조는 `page-unreadable`이다.
- 결과 위의 형식·품질은 무대와 같은 저장값이다. 결과 줄은 길이를 얹은 썸네일, 두 줄까지 보이는 제목, 채널, 조회수·올린 시기와 요청 상태를 보여 준다. 목록 끝의 `YouTube에서 더 보기`는 같은 검색어의 YouTube 검색 페이지를 새 탭에 연다.
- 결과의 다운로드 버튼은 지금 고른 형식·품질과 제목 기반 파일명으로 바로 요청하고, 썸네일이나 제목을 누르면 그 영상이 무대에 올라간다. 결과 줄의 상태는 같은 영상의 최신 job에서 도출한다: 진행 중이면 다운로드 버튼을 숨기고 썸네일 테두리로 진행을 보이고, 완료면 `완료`와 다운로드 버튼을, 고른 조건의 실패면 이유 한 줄과 다시 시도할 수 있을 때만 `다시 시도`를 보인다. 요청한 적 없거나 만료됐거나 실패와 다른 조건을 골랐으면 다운로드 버튼만 보인다.

### 설정 화면

- 헤더의 격자 아이콘과 설정 아이콘이 Popup 안의 `settings` 화면을 연다. 격자 아이콘의 표시는 썸네일 버튼 상태를 색과 모양으로 함께 보여 준다: 아이콘 없는 빨간 점 = 아직 켜지 않음, 초록 체크 배지 = 켜짐, crimson 느낌표 배지 = 거부·오류. 격자 아이콘의 접근 가능한 이름은 `썸네일 버튼 설정, 꺼짐`처럼 행동(설정 열기)과 상태를 함께 말한다.
- 테마 선호는 시스템·라이트·다크 세 칸(모니터·해·달 아이콘)이고 기존 저장 방식을 유지한다.
- 썸네일 버튼 행: 꺼짐(스위치) → 켜기(권한 요청 중 회전 아이콘) → 켜짐(스위치 on), 거부·오류는 crimson 행·이유 한 줄(거부: `권한이 거부되어 표시하지 않아요. 권한을 다시 요청해 보세요.`)·`권한 다시 요청` 버튼이다. 켜진 스위치를 끄면 썸네일 버튼 설정만 끄고 YouTube optional host permission은 그대로 두며, 이후 자동 주입이 멈춘다. 이미 열린 탭의 버튼은 다음 이동이나 새로고침 때 사라진다. 권한을 밖(Chrome 확장 프로그램 설정)에서 취소하면 스위치와 헤더 점이 꺼진 상태로 보인다.
- 저작권·플랫폼 정책 안내와 완료 파일 보관 기간(job의 `retentionDays`, 기본 7일) 안내를 보여 준다.

### 사용자 승인 동작 (2026-11-13 리뷰 결정)

spec에 따로 적히지 않았거나 해석이 갈리는 아래 동작은 현재 구현대로 유지하기로 사용자가 정했다.

- 무대 제목 줄은 저장 파일명이라 경로 구분자(`/`, `\`)와 제어 문자를 공백으로 정리한 값을 보인다. 원래 제목을 따로 보이지 않는다.
- 완료 파일 만료는 서버의 `expired` 외에 요청 생성 시각(`createdAt`) + `retentionDays`로도 판정한다. job에 완료 시각이 없어 서버보다 조금 일찍 만료로 볼 수 있지만, 이미 지워진 주소를 내밀지 않으려는 보수적 선택이다. Overlay 카드 상태와 검색 결과도 같은 판정을 쓴다.
- 입력칸 밖에서 붙여넣은 글자도 무대 원본 주소로 받는다. 탭 영상이 무대에 있어도 다른 영상으로 바꿀 수 있다.
- 파일명 편집 중 Escape는 편집을 취소하고 이전 이름으로 돌아간다.
- 형식·품질 저장에 실패하면 `설정을 저장하지 못했어요.` 오류 한 줄로 알린다.
- 최근 요청 행동은 실행 중에 같은 항목을 다시 누를 수 없게 잠그고, 시작 성공(`다운로드를 다시 시작했어요`·`다시 요청했어요`)을 live region으로 알린다.
- 썸네일 버튼 끄기(설정 저장)가 실패하면 실제 상태를 다시 읽어, 켜져 있으면 켜짐 그대로 끄지 못한 이유 한 줄만 보인다.

### YouTube 썸네일 Overlay

- 썸네일 버튼 설정(`chrome.storage.local`의 `youtubeOverlayEnabled`)은 `https://www.youtube.com/*` optional Host Permission과 따로 저장한다. Overlay는 설정이 켜져 있고 권한도 있을 때만 주입한다(시작할 때, 탭을 옮길 때, 활성 탭에 주입할 때 모두).
- Popup 설정 화면의 썸네일 버튼 스위치를 켤 때 권한이 없으면 요청한 뒤 설정을 켜고, 끌 때는 설정만 끈다. 권한은 해제하지 않는다.
- 설정값이 없는 기존 설치는 처음 읽을 때 현재 권한 보유 여부를 첫 설정값으로 저장해 업데이트 뒤에도 켠 상태를 유지한다. 권한 요청은 이 이관을 먼저 끝낸 뒤에 한다(`requestPermission`). 순서가 바뀌면 권한만 허용한 사용자의 썸네일 버튼이 켜진다.
- 스위치를 켜는 동안 권한 창 때문에 Popup이 닫혀 설정 저장이 실행되지 못해도, 요청 시각(`youtubeOverlayEnableRequestedAt`, 2분 안)이 남아 있고 권한이 허용돼 있으면 다음에 읽을 때 설정을 켠다. 시간이 지난 요청은 무시하고, 검색이 권한을 요청할 때는 남은 요청 시각을 먼저 지워, 검색 권한만 허용돼도 썸네일 버튼이 켜지지 않는다.
- 설정은 켜져 있는데 권한이 밖에서 취소됐으면 다음에 읽을 때 설정도 꺼 둬, 나중에 권한만 다시 허용돼도 썸네일 버튼이 되살아나지 않는다.
- 권한을 거부해도 Popup의 무대·붙여넣기·파일명 편집·오류 복구 흐름은 계속 사용할 수 있다.
- 권한이 허용되면 홈, 검색 결과, 구독 피드, 시청 페이지 추천 영역, 채널 홈·동영상 탭·채널 안 검색(`/@handle`, `/channel/<id>`, `/c/<name>`, `/user/<name>` 아래의 탭 없음·`featured`·`videos`·`search`)의 일반 영상 카드에만 Overlay를 표시한다. Shorts URL과 재생목록·믹스 카드는 제외한다. 채널의 Shorts·라이브·재생목록 등 다른 탭에는 표시하지 않는다.
- 썸네일에 마우스를 올리거나 키보드로 포커스하면 오른쪽 위에 형식 원형 아이콘 버튼 두 개(오디오·비디오)와 품질 막대 세 개가 나타난다. 오디오를 고르면 막대 숫자가 `128 / 192 / 320`(kbps), 비디오면 `360 / 720 / 1080`(p)이 된다. 형식 선택은 같은 페이지 안에서만 기억한다.
- 품질 막대를 누르면 별도 패널 없이 바로 기존 `youtube-overlay-download` 메시지로 접수한다.
- 카드 제목을 파일명 후보로 전달하고 Background에서 경로 구분자·제어 문자를 제거한다. 제목이 비어 있거나 `.`/`..`이면 video ID를 사용한다.
- 카드 진행 상태: Overlay 스크립트가 저장된 최근 요청 목록(`recentDownloadJobs`)의 storage 변경을 구독하고, 카드 영상 ID와 같은 영상의 최신 job 상태를 카드 왼쪽 위에 그린다(시안은 오른쪽 위지만 호버 조작과 겹치지 않게 왼쪽 위로 두기로 사용자가 정했다). 대기는 시계와 회전 링, 처리는 회전 링, 완료는 초록 체크 배지(약 3초 뒤 사라짐), 실패는 crimson 다시 시도 버튼 배지다. 실패 배지를 누르면 같은 형식·품질로 다시 접수한다. 배지는 호버와 관계없이 보이고, 카드가 다시 그려져도 같은 매칭으로 다시 표시한다. 최근 5건 보관 목록에 있는 job만 표시하고, 만료된 job은 표시하지 않는다. 새 background→content 메시지는 쓰지 않는다. 페이지를 연 뒤 첫 목록 읽기가 끝나기 전에 온 storage 변경은 모아 두었다가 첫 목록 다음에 비교하므로, 그 사이 완료된 job에도 완료 배지가 뜬다.
- 페이지에는 단일 전역 Toast를 사용한다. 진행·접수·실패 Toast는 미니 썸네일, 상태 아이콘, 형식 아이콘과 품질, 닫기 버튼으로 구성하고 실패 Toast에는 다시 시도 버튼을 더한다. 품질 막대를 누르면 Background 응답을 기다리는 동안 중립 회전 링 진행 Toast(live region `요청을 보내고 있어요`)를 보이고, 접수 응답을 받은 뒤 체크 접수 Toast(`요청을 접수했어요`, 약 4초 뒤 닫힘)로, 실패하면 실패 Toast로 바꾼다. 진행·접수 문장은 화면에 보이지 않고 live region으로만 전달하고, 실패 Toast만 이유 한 줄을 화면에도 보인다. Toast는 고정 상단 바 아래 16px에 둔다. 백분율 진행률은 표시하지 않는다.
- Overlay 배치와 호버 판정: 카드마다 Shadow Root host를 하나씩 만들어 카드 안이 아니라 `body` 직하위 `position:fixed` 레이어(`z-index` 2147483646, Toast 바로 아래)에 둔다. YouTube 호버 미리보기(썸네일 재생)는 카드 밖 레이어가 썸네일을 덮고 포인터를 받아, 썸네일 링크의 `pointerleave`가 먼저 오기 때문이다. 그래서 호버는 링크 이벤트 대신 document `pointermove`(와 링크 `pointerenter`) 좌표가 썸네일의 보이는 영역 안에 있는지로 판정한다. host는 썸네일에서 viewport 밖, 고정 상단 바(`ytd-masthead`) 아래, `overflow`가 자르는 부모 밖을 뺀 영역에 맞춰 놓는다. 위치·판정은 scroll·resize·pointer 이동·썸네일 크기 변화(`ResizeObserver`)를 `requestAnimationFrame` 한 번으로 묶어 갱신한다. 채널 홈 shelf처럼 scroll 없이 `transform` transition으로 카드를 미는 목록은 `transitionrun`부터 끝날 때까지(최대 1초) 프레임마다 따라간다. 카드가 사라지거나 다른 영상에 재사용되면 host도 지운다. 한계: 모달·메뉴처럼 썸네일을 덮는 다른 요소와 scroll·크기 변화·`transform` transition 없이 일어나는 위치 이동은 판정하지 않는다.
- 키보드: host가 카드 밖이라 Tab 순서가 끊기므로, 링크에서 Tab을 누르면 Overlay 첫 버튼으로, 첫 버튼에서 Shift+Tab은 링크로, 마지막 버튼에서 Tab은 링크 다음 요소로 직접 이어 준다. 상태 배지만 있는 카드에서는 투명한 Overlay 버튼이 `body` 끝 Tab 순서에 남고, 포커스하면 호버 UI가 보인다.
- Overlay UI는 카드 Shadow Root에 격리하고, `docs/DESIGN.md`의 "Chrome popup·Overlay 최소 UI 계약"(어두운 scrim 위 흰 아이콘, 44px 조작 영역, blue focus, 줄어든 동작 설정에서 회전 정지)과 `Pretendard Variable`을 적용한다.

## API 호출 계약

### 서버 기준

- 운영 API 서버 주소는 `https://mytube-extract-api.codeliners.cc`다.
- 로컬 API 서버 주소는 `http://127.0.0.1:5011`다.
- 서버 상태 확인은 `GET /health`를 사용한다.
- API CORS는 no-origin 요청, 운영 web origin, local preview/dev origin만 허용한다.
- 고정 extension ID 기반 `chrome-extension://...` origin 허용은 현재 제외되어 있으므로 확장 프로그램 MVP의 필수 조건으로 두지 않는다.

### Download job API

확장 프로그램은 아래 job endpoint를 사용한다. API 서버의 job 생성·상태·파일 응답 계약은 `docs/server/endpoints/*`를 기준으로 한다.

```text
POST /downloads
GET /downloads/{JOB_ID}
GET /downloads/{JOB_ID}/file
```

job 생성 body는 `type`, `url`, `quality`를 사용하며 popup·overlay가 선택한 품질은 Background message 경계에서 mode별 허용 조합으로 다시 검증한다. 파일명은 서버 요청에 포함하지 않고 `chrome.downloads.download()` 호출 시 로컬 filename으로만 전달한다.

상태 조회 응답의 `downloadUrl`이 유효한 완료 job만 로컬 다운로드한다. `displayStatus: expired`는 실제 `status: completed`와 별개로 파일이 더 이상 없다는 뜻이므로 실패 안내로 처리한다.

### 서버에 유지되는 기존 직접 다운로드 계약

API 서버는 기존 직접 다운로드 계약도 계속 지원하지만, 현재 Chrome 확장 프로그램 job 흐름에서는 사용하지 않는다.

```text
GET /audio?url={MEDIA_URL}
GET /audio?url={MEDIA_URL}&filename={FILENAME}&bitrate={BITRATE}
GET /video?url={MEDIA_URL}
GET /video?url={MEDIA_URL}&filename={FILENAME}&resolution={RESOLUTION}
```

직접 endpoint 응답은 각각 `audio/mpeg` 또는 `video/mp4` content type과 attachment disposition을 가진 파일 다운로드다.

### 유지되는 서버 호환 계약

API 서버는 기존 YouTube video ID path endpoint도 계속 지원한다.

```text
GET /audio/{YOUTUBE_VIDEO_ID}
GET /video/{YOUTUBE_VIDEO_ID}
```

Chrome 확장 프로그램은 현재 `POST /downloads`와 job 상태·파일 endpoint를 사용한다.

## URL 입력 규칙

- `sourceUrl`은 비어 있으면 안 된다.
- `sourceUrl`은 `youtube.com/watch`, `www.youtube.com/watch`, `youtu.be/{id}`, `www.youtu.be/{id}`, `youtube.com/shorts/{id}`, `www.youtube.com/shorts/{id}`, `youtube.com/live/{id}`, `www.youtube.com/live/{id}` URL이어야 한다. `m.youtube.com`과 `music.youtube.com`의 같은 경로도 받는다.
- `v` query 값은 11자 YouTube video ID 형식이어야 한다.
- `youtu.be`, Shorts, Live, `m.youtube.com`, `music.youtube.com` URL은 API 호출 전 `https://www.youtube.com/watch?v={id}` 형식으로 정규화한다.
- 기타 `http/https` URL은 이번 확장 프로그램 MVP에서 지원하지 않는다.
- 입력한 원본 URL은 기본적으로 Chrome storage에 저장하지 않는다.

## Popup 상태

| 상태(`PopupStatusKind`) | 무대 | 조건 | 사용자 동작 |
| --- | --- | --- | --- |
| `missing-source-url` | `empty` 붙여넣기 칸 | 원본 URL이 비어 있음(YouTube가 아닌 탭 포함) | 주소 붙여넣기·입력 |
| `invalid-source-url` | `invalid` 오류 칸 | 원본 URL이 지원 YouTube URL 형식이 아님 | 지우고 다시 입력 |
| `ready` | `tab`·`pasted`, `idle` | 원본 URL이 유효한 지원 YouTube URL임 | 형식·품질을 골라 추출 |
| `checking-server` | `checking` | `/health` 확인·제출 중 | 대기 |
| `job-queued` | `queued` | job이 생성되어 대기 중 | 대기(Popup을 닫아도 계속) |
| `job-processing` | `processing` | 서버가 추출·업로드를 처리 중 | 대기(Popup을 닫아도 계속) |
| `download-started` | `done` | job 완료 후 로컬 다운로드 시작 | 약 1.8초 뒤 준비 상태로 복귀 |
| `download-failed` | `failed` | job 실패, 서버가 거부한 접수, 만료, Chrome 다운로드 시작 실패 | 다시 시도할 수 있는 실패는 같은 자리에서 다시 시도, 다시 시도할 수 없는 실패는 형식·품질을 바꿔야 다시 요청 |
| `server-unreachable` | `unreachable` | `/health` 요청 실패·비정상 응답 등 서버 연결 실패 | 같은 자리에서 다시 시도 |
| `options-save-failed` | 단계 변화 없음 | 형식·품질 저장 실패 | 안내만 표시 |

## Chrome 권한과 파일 구조

### Manifest

- `storage`는 모드, 비트레이트, 해상도 같은 non-sensitive 기본 옵션과 job 기록 저장에 사용한다. 파일명과 원본 URL은 저장하지 않는다.
- `downloads` 권한은 Chrome downloads API로 다운로드를 시작하는 데 사용한다.
- `activeTab`은 확장 아이콘 클릭으로 부여되며, Popup이 열릴 때 활성 탭 URL·제목을 한 번 읽는 데 사용한다. 이 때문에 manifest 권한을 늘리지 않는다.
- `scripting`은 권한 허용 후 현재 YouTube 탭에 `youtube-overlay.js`를 주입하는 데 사용한다.
- `optional_host_permissions`는 `https://www.youtube.com/*` 하나만 선언한다. YouTube 권한은 사용자가 Popup 설정 화면의 썸네일 버튼 스위치를 켤 때 요청한다. 스위치를 꺼도 권한은 해제하지 않으며, 범위는 늘리지 않는다.
- `content_scripts` manifest 등록은 사용하지 않는다. WXT unlisted script 산출물은 Background의 `chrome.scripting.executeScript()`로 주입한다.
- `web_accessible_resources`는 YouTube Shadow Root에서 기존 `public/fonts/PretendardVariable.woff2`를 사용할 수 있도록 YouTube match에 한해 노출한다.
- `host_permissions`는 `WXT_MYTUBE_EXTRACT_API_BASE_URL`, `MYTUBE_EXTRACT_API_BASE_URL`, `WXT_MEDIA_NEST_API_BASE_URL`, `MEDIA_NEST_API_BASE_URL` 순서로 origin을 고르고, 값이 없거나 URL parsing에 실패하면 `https://mytube-extract-api.codeliners.cc/*`를 사용한다. 값은 셸 환경 변수와 `apps/chrome-extension/.env*` 파일에서 읽고, 셸 값이 우선한다. WXT가 config module을 평가한 뒤에 `.env`를 적재하므로 `manifest`는 함수로 두어 runtime `import.meta.env`와 같은 주소를 보게 한다. `tools/verify-extension-package.js`도 같은 `.env*` 파일 순서로 기대값을 계산한다. 운영 build는 `https://mytube-extract-api.codeliners.cc/*`, 로컬 dev는 `http://127.0.0.1:5011/*`만 필요하다.
- manifest 값은 `wxt.config.ts`와 WXT popup entrypoint에서 생성되며, production output은 `.output/chrome-mv3/manifest.json`에 생성된다.

### Popup

- WXT popup entrypoint는 React app mount와 style import를 담당한다.
- Popup application model은 형식·품질 로드/저장, 활성 탭 자동 읽기, URL 입력 검증, 무대·화면 상태 도출, Background job bridge 구독·제출, 최근 요청 행동, YouTube Overlay 권한 켜기·끄기 상태 전이를 담당한다.
- React component는 도출된 상태 렌더링과 사용자 입력 전달만 담당한다.
- `main` 화면은 무대(또는 붙여넣기 칸), 파일명 제목 줄, 형식 아이콘 두 칸, 품질 막대 세 개, 추출 버튼, 최근 요청 줄을 제공한다. 헤더에는 로고, 격자 아이콘(썸네일 버튼 상태 점), 설정 아이콘을 둔다.
- 테마·썸네일 버튼 권한·정책·보관 안내는 `settings` 화면에, 최근 요청 목록은 `recent` 화면에 둔다.
- API 서버 주소는 UI에 표시하거나 입력받지 않는다.

### Background와 메시지

- Content Script는 `youtube-overlay-download` 메시지에 mode, 숫자 quality, video ID, 제목을 담아 전달한다. Popup도 `download-job-submit` 메시지로 mode·문자열 quality·원본 URL·로컬 파일명을 전달한다.
- Background는 두 메시지를 다시 검증하고 공용 job manager에서 job 생성·폴링·active/recent storage 저장·알림·`chrome.downloads.download()`를 수행한다.
- Background의 `/health` 확인과 다운로드 URL 실행은 확장 API host permission 경계에서 수행하므로 API CORS 계약은 변경하지 않는다.
- Popup은 `youtube-overlay-enable` 메시지로 현재 활성 YouTube 탭 주입을 요청한다. 이후 YouTube navigation과 새 탭은 썸네일 버튼 설정과 권한을 모두 확인한 뒤 자동 주입한다.

## 다운로드 실행 방식 결정

현재 MVP는 `chrome.downloads.download`를 사용한다. 구현 중 권한 또는 런타임 제약이 확인되면 다운로드 URL을 새 탭 또는 현재 창으로 여는 방식으로 축소할 수 있다.

| 방식 | 장점 | 주의사항 |
| --- | --- | --- |
| 다운로드 URL을 새 탭 또는 현재 창으로 열기 | attachment 응답을 브라우저 기본 다운로드 흐름에 맡길 수 있음 | popup 상태에서 시작 결과를 세밀하게 알기 어려움 |
| `chrome.downloads.download` 사용 | 다운로드 시작 실패를 extension에서 더 명확히 다룰 수 있음 | `downloads` 권한과 URL 접근 권한을 manifest에 반영해야 함 |

## 검증 기준

- Chrome load unpacked에서 manifest 오류 없이 확장 프로그램이 로드된다.
- popup이 CSS와 script를 정상 로드한다.
- 지원 YouTube 탭에서 popup을 열면 원본이 자동 지정되어 무대에 썸네일·제목이 보인다. YouTube가 아닌 탭에서는 붙여넣기 칸이 보인다.
- 원본 URL 입력이 비어 있으면 다운로드 액션이 비활성화된다.
- 원본 URL 입력이 유효하지 않으면 다운로드 액션이 비활성화되고 URL 오류 상태를 보여준다.
- 원본 URL 입력이 유효한 YouTube watch, youtu.be, Shorts, Live URL이면 현재 탭 위치와 관계없이 다운로드 액션이 활성화된다.
- 제출 후 무대 단계가 `checking` → `queued` → `processing` → `done` → `idle`로 바뀌고, job 실패는 `failed`, 서버 연결 실패는 `unreachable`로 구분된다. 다른 영상의 job은 무대 단계를 바꾸지 않는다.
- 파일명은 storage에 저장되지 않고 원본이 바뀌면 비워진다. 형식·품질은 저장된다.
- 오디오·비디오 모드에서 `POST /downloads` body에 mode별 품질과 정규화한 source URL이 전달된다.
- job 상태 조회가 완료되면 file endpoint URL과 선택한 local filename으로 Chrome 다운로드가 시작된다.
- Popup과 Overlay에서 서로 다른 mode·quality 조합이 Background message 경계를 통과하지 않는다.
- `bitrate`는 `128/192/320`, `resolution`은 `360/720/1080` 중에서만 고를 수 있고, 저장된 값이 이 범위를 벗어나면 각 모드 기본값으로 대체된다.
- API base URL은 `WXT_MYTUBE_EXTRACT_API_BASE_URL`을 사용하고 popup UI에서 바꿀 수 없다.
- 서버가 꺼져 있거나 health check가 실패할 때 사용자에게 서버 미응답 상태를 보여준다.
- `pnpm --filter chrome-extension run dev`는 API health와 WXT dev output manifest 준비 상태를 터미널에 표시하고, `http://localhost:3000/popup.html` 개발용 preview를 자동으로 열어 popup UI를 바로 볼 수 있게 해야 한다.
- 개발용 preview는 Chrome extension runtime이 없는 localhost 환경에서만 fake Chrome API를 설치하고, 실제 extension runtime에서는 기존 Chrome API를 그대로 사용해야 한다.
- `pnpm dev:smoke`는 이미 실행 중인 WXT dev output `.output/chrome-mv3-dev`를 load unpacked로 열어 popup 렌더링을 빠르게 확인한다.
- `pnpm --filter chrome-extension run build`가 WXT generated manifest, popup asset, 권한, icon 참조를 검증한다.
- `pnpm --filter chrome-extension run build:production`은 `.env` 값과 관계없이 운영 API 주소(`https://mytube-extract-api.codeliners.cc`)로 같은 빌드를 한다. `test:browser`와 `test:browser:overlay`는 이 빌드를 쓰므로, 검사를 돌린 뒤에도 `.output/chrome-mv3`에는 운영 주소 빌드가 남는다.
- `pnpm --filter chrome-extension run test`가 URL 검증, job API 매핑, active/recent storage 직렬화·복구, popup 상태 전이, Overlay 품질·메시지·파일명·권한 계약을 검증한다.
- `pnpm --filter chrome-extension run lint`가 WXT type generation과 TypeScript compile을 검증한다.
- `pnpm --filter chrome-extension run test:browser`가 실제 API `/health`, WXT load unpacked 렌더링, built popup의 무대 자동 지정·붙여넣기 칸·잘못된 주소·서버 실패·접수 거부·다운로드 시작·파일명 편집·진행 복원과 줄어든 동작·가짜 진행률(값 없음 → 42 → 100 → 완료)로 무대·최근 요청 화면·검색 결과의 진행 테두리·최근 요청 줄과 목록·설정 화면의 테마와 썸네일 버튼 권한 흐름, 그리고 Overlay 스모크를 검증한다. 실제 API에는 `/health` GET만 보내고 나머지 API 응답은 가짜로 대신한다. 붙여넣은 영상의 접수 뒤 API 제목 표시와 200% 확대에서 무대·최근 요청·설정 화면의 조작이 잘리거나 가려지지 않는지도 확인한다. 저장해 둔 가짜 검색 결과 페이지로 권한 안내·검색 중·결과·결과 없음·네트워크 실패·페이지 읽기 실패·다시 시도, 같은 탭을 다시 읽어 Popup을 다시 연 것처럼 만든 마지막 검색 복원(영상 탭이 아닐 때 검색 화면, 영상 탭일 때 무대와 돋보기 뒤의 결과, 권한 창 때문에 닫힌 뒤 같은 검색어로 이어 검색)과 검색 안내 화면의 200% 확대도 확인한다. 가짜 Chrome API의 `storage.session`은 `sessionStorage`로 대신한다. 스모크는 빌드 manifest의 API host permission에서 번들이 쓰는 API origin을 읽어 그 origin을 가로채므로, `.env`에 다른 API 주소가 있어도 기본 실행이 통과한다. `MYTUBE_EXTRACT_POPUP_SCREENSHOT_DIR`·`MYTUBE_EXTRACT_OVERLAY_SCREENSHOT_DIR`를 지정하면 상태별 캡처를 남긴다.
- `pnpm --filter chrome-extension run test:browser:overlay`가 Overlay unlisted script의 형식 아이콘·품질 막대, 품질 클릭 제출, 썸네일 호버 미리보기 모사 레이어가 덮어도 유지되는 호버 UI와 클릭 전달, 상단 바·`overflow` 부모에 가려진 영역 처리, `pointermove` 전 `pointerenter` 인식, 썸네일 크기 변화 추적, Tab 순서 이음, 저장된 job 변경에 따른 카드 상태 배지, 실패 배지 재시도, 응답 전 진행 Toast와 응답 뒤 접수 Toast를 포함한 전역 Toast, Shorts 제외, 동적 카드, 중복 주입을 검증한다. 이어서 채널 smoke(`youtube-overlay-channel-smoke.mjs`)가 채널 동영상 탭·채널 홈 shelf·채널 안 검색의 `yt-lockup-view-model`·`ytd-video-renderer` 카드에 Overlay가 한 번씩만 붙는지, 카드 제목을 읽어 요청하는지, 재생목록 카드와 지원하지 않는 채널 탭을 제외하는지, shelf를 `transform` transition으로 밀어도 상태 배지가 썸네일을 따라가는지 검증한다.
- 실제 Chrome에서 새 프로필로 optional permission을 허용한 뒤 YouTube 홈·검색·구독·시청 추천 영역·채널 홈·채널 동영상 탭·채널 안 검색을 직접 열어 selector와 실제 다운로드를 확인해야 한다. 자동 fixture smoke 통과만으로 실제 YouTube 동작을 완료 처리하지 않는다. 특히 썸네일 재생을 켠 상태에서 호버 UI 유지·클릭, 오버레이 버튼으로 포인터를 옮길 때 미리보기가 닫히는지, Tab으로 썸네일에 포커스했을 때 호버 UI가 보이는지는 사람이 확인해야 한다(fixture는 번들 코드를 읽고 모사한 것이다).

## 후속 보류 사항

- API 서버 계약 변경
- 고정 extension ID 기반 CORS 허용
- Chrome Web Store 배포 자동화
- shared package로 API client 또는 URL builder 추출
- 진행률의 퍼센트 숫자·남은 시간 표시(진행은 Popup 썸네일 테두리로만 보인다)
- 입력 URL 저장 또는 최근 URL 목록
- YouTube Shorts Overlay 지원
