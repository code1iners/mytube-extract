import { type ChangeEvent, type FormEvent, type RefObject, useEffect, useState } from 'react';
import { type DownloadMode, getYoutubeThumbnailUrl } from '../domain/download-options/download-options';
import { type PopupSearchState, type YoutubeSearchVideo, buildYoutubeSearchPageUrl } from '../domain/youtube-search/youtube-search';
import { type PopupSearchSnapshot, type SearchResultRequest } from '../features/popup-download/popup-download-model';
import { ModeToggle, QualityBars, VideoThumbnail } from './popup-controls';
import { PopupIcon } from './popup-icons';
import { PROGRESS_BORDER_SHAPES, ProgressBorder } from './popup-progress-border';

/** 결과 없음과 실패 화면의 제목·이유. 실패 이유는 원인별로 한 줄이고 화면 구성과 버튼은 같다. */
const SEARCH_NOTICES = {
  empty: { reason: '다른 검색어로 찾아보세요.', title: '검색 결과가 없어요' },
  'network-failed': { reason: '인터넷 연결을 확인하고 다시 시도해 주세요.', title: '검색 결과를 가져오지 못했어요' },
  'page-unreadable': { reason: '잠시 후 다시 시도하거나 YouTube에서 검색해 주세요.', title: '검색 결과를 가져오지 못했어요' },
} as const;

/** 검색 중 목록 자리를 채울 줄 수. 스크롤 없이 Popup 높이에 들어가는 만큼이다. */
const LOADING_ROW_COUNT = 5;

/** Popup 검색 화면. 검색칸, 무대와 같은 값을 쓰는 형식·품질, 결과 목록 또는 권한 안내를 보여 준다. */
export function PopupSearchView(props: {
  /** 검색어와 검색 상태. */
  search: PopupSearchSnapshot;
  /** 선택 형식. */
  mode: DownloadMode;
  /** 선택 품질 값. */
  quality: string;
  /** 형식·품질을 저장하지 못한 이유. 문제가 없으면 빈 문자열이다. */
  saveProblem: string;
  /** 결과 영상 ID별 요청 상태. */
  requests: Record<string, SearchResultRequest>;
  /** 검색칸 ref. 화면을 열면 포커스를 받는다. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** 검색어 제출. */
  onSubmit: (query: string) => void;
  /** 권한 안내에서 허용. 검색칸에 남은 검색어를 함께 넘긴다. */
  onAllowAccess: (query: string) => void;
  /** 결과 영상을 지금 고른 형식·품질로 요청한다. 다시 시도도 같은 동작이다. */
  onRequest: (videoId: string) => void;
  /** 결과 영상을 무대에 올린다. */
  onOpen: (videoId: string) => void;
  /** 무대로 돌아가기. */
  onBack: () => void;
  /** 형식 변경. */
  onModeChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** 품질 변경. */
  onQualityChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  // States.

  /** 검색칸의 입력값. Enter로 제출하기 전까지 검색에 쓰지 않는다. */
  const [draft, setDraft] = useState(props.search.query);

  // Computed.

  /** 검색 상태. */
  const state = props.search.state;

  // Effects.

  useEffect(function returnFocusAfterAccessGuide() {
    // 허용한 뒤 안내와 버튼이 사라지면 포커스를 잃으므로 검색칸으로 돌려준다.
    if (state.kind === 'loading' && document.activeElement === document.body) {
      props.inputRef.current?.focus();
    }
  }, [props.inputRef, state.kind]);

  // Handlers.

  /** Enter로 검색한다. */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit(draft);
  }

  /** 검색칸만 비우고 바로 새 검색어를 입력할 수 있게 한다. 보던 결과는 그대로 둔다. */
  function handleClear() {
    setDraft('');
    props.inputRef.current?.focus();
  }

  return <main className="popup-shell popup-shell--search" data-search={state.kind} data-view="search">
    <div className="search-top">
      <header className="popup-header">
        <button aria-label="뒤로" className="icon-button" type="button" onClick={props.onBack}><PopupIcon name="back" /></button>
        <form className="search-field" role="search" onSubmit={handleSubmit}>
          <PopupIcon className="search-field__icon" name="search" />
          <input ref={props.inputRef} aria-label="YouTube 검색" autoComplete="off" className="search-field__input" enterKeyHint="search" name="query" placeholder="YouTube 검색" spellCheck={false} type="text" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
          {draft ? <button aria-label="검색어 지우기" className="icon-button" type="button" onClick={handleClear}><PopupIcon name="x" /></button> : null}
        </form>
      </header>
      {state.kind === 'permission' || isNoticeState(state) ? null : <div className="search-options">
        <ModeToggle disabled={false} mode={props.mode} onChange={props.onModeChange} />
        <QualityBars disabled={false} mode={props.mode} value={props.quality} onChange={props.onQualityChange} />
      </div>}
      {props.saveProblem ? <p className="stage-problem" role="alert"><PopupIcon name="alert" /><span>{props.saveProblem}</span></p> : null}
    </div>
    {state.kind === 'permission' ? <AccessGuide onAllow={() => props.onAllowAccess(draft)} /> : null}
    {isNoticeState(state) ? <SearchNotice kind={state.kind} query={props.search.query} onRetry={() => props.onSubmit(props.search.query)} /> : null}
    {state.kind === 'loading' ? <LoadingRows /> : null}
    {state.kind === 'results' ? <SearchResultList query={props.search.query} requests={props.requests} videos={state.videos} onOpen={props.onOpen} onRequest={props.onRequest} /> : null}
    <p aria-live="polite" className="visually-hidden" role="status">{getSearchAnnouncement(state)}</p>
  </main>;
}

/** 첫 검색에서 Chrome 확인 창을 띄우기 전에 YouTube 접근이 왜 필요한지 알리는 안내. */
function AccessGuide(props: { /** 허용하고 검색. */ onAllow: () => void }) {
  return <section className="search-guide">
    <PopupIcon className="search-guide__icon" name="search" />
    <h1 className="search-guide__title">YouTube 접근을 허용해 주세요</h1>
    <p className="search-guide__text">검색 결과를 가져올 때 필요해요. 로그인 정보는 보내지 않아요.</p>
    <button className="search-guide__action" type="button" onClick={props.onAllow}>허용하고 검색</button>
  </section>;
}

/** 결과 없음이나 실패를 알리는 상태인지 확인한다. */
function isNoticeState(state: PopupSearchState): state is Extract<PopupSearchState, { kind: keyof typeof SEARCH_NOTICES }> {
  return state.kind === 'empty' || state.kind === 'network-failed' || state.kind === 'page-unreadable';
}

/**
 * 결과 없음·검색 실패 안내. 둘은 문구로 구분하고, 실패에서만 `다시 시도`를 둔다.
 * 어느 쪽이든 같은 검색어를 YouTube에서 이어서 찾을 수 있고, 검색칸의 주소 입력과 뒤로 버튼은 그대로 쓸 수 있다.
 */
function SearchNotice(props: { /** 안내 종류. */ kind: keyof typeof SEARCH_NOTICES; /** 마지막으로 검색한 검색어. */ query: string; /** 같은 검색어로 다시 검색한다. */ onRetry: () => void }) {
  /** 안내 문구. */
  const notice = SEARCH_NOTICES[props.kind];
  /** 실패 안내인지 여부. */
  const failed = props.kind !== 'empty';

  return <section className="search-guide search-notice" data-notice={props.kind}>
    <PopupIcon className={failed ? 'search-guide__icon is-failed' : 'search-guide__icon'} name={failed ? 'alert' : 'search'} />
    <h1 className="search-guide__title">{notice.title}</h1>
    <p className="search-guide__text">{notice.reason}</p>
    <div className="search-notice__actions">
      {failed ? <button className="search-guide__action" type="button" onClick={props.onRetry}><PopupIcon name="retry" />다시 시도</button> : null}
      <a className="search-more" href={buildYoutubeSearchPageUrl(props.query)} rel="noreferrer" target="_blank"><PopupIcon name="external" />YouTube에서 검색</a>
    </div>
  </section>;
}

/** 결과를 기다리는 동안 목록 자리를 채우는 회색 줄. 장식이라 읽지 않는다. */
function LoadingRows() {
  return <ul aria-hidden="true" className="search-list search-list--loading">
    {Array.from({ length: LOADING_ROW_COUNT }, (_, index) => <li key={index} className="search-row">
      <span className="video-thumb" />
      <span className="search-row__meta"><i /><i /><i /></span>
    </li>)}
  </ul>;
}

/** 검색 결과 목록과, 같은 검색어를 YouTube에서 이어서 찾는 링크. */
function SearchResultList(props: { /** 결과의 검색어. */ query: string; /** 영상 목록. */ videos: YoutubeSearchVideo[]; /** 영상 ID별 요청 상태. */ requests: Record<string, SearchResultRequest>; /** 요청. */ onRequest: (videoId: string) => void; /** 무대에 올리기. */ onOpen: (videoId: string) => void }) {
  return <>
    <ul aria-label="검색 결과" className="search-list">
      {props.videos.map((video) => <SearchResultRow key={video.videoId} request={props.requests[video.videoId] ?? IDLE_REQUEST} video={video} onOpen={props.onOpen} onRequest={props.onRequest} />)}
    </ul>
    <a className="search-more" href={buildYoutubeSearchPageUrl(props.query)} rel="noreferrer" target="_blank"><PopupIcon name="external" />YouTube에서 더 보기</a>
  </>;
}

/** 요청 상태를 아직 모르는 결과의 기본 상태. */
const IDLE_REQUEST: SearchResultRequest = { kind: 'idle' };

/** 검색 결과 한 줄: 길이를 얹고 진행 테두리를 두른 썸네일, 두 줄까지 보이는 제목, 채널, 조회수와 올린 시기, 요청 상태와 버튼. 모르는 값은 자리를 비우지 않고 뺀다. */
function SearchResultRow(props: { /** 그릴 영상. */ video: YoutubeSearchVideo; /** 이 영상의 요청 상태. */ request: SearchResultRequest; /** 요청. */ onRequest: (videoId: string) => void; /** 무대에 올리기. */ onOpen: (videoId: string) => void }) {
  /** 조회수와 올린 시기 한 줄. */
  const detail = [props.video.viewCount, props.video.publishedTime].filter(Boolean).join(' · ');
  /** 눈에 보이는 요청 상태 한 줄. 검색 결과는 `완료`와 실패 이유만 글자로 보이므로 요청하지 않았거나 진행 중이면 비어 있다. */
  const statusText = props.request.kind === 'done' ? '완료' : props.request.kind === 'failed' ? props.request.message : '';
  /** 진행 중일 때 보조 기술에만 전하는 상태(서버 확인 중·대기 중·받는 중·마무리 중). 상태가 바뀔 때만 문장이 바뀐다. */
  const busyAnnouncement = props.request.kind === 'busy' ? props.request.progress.label ?? '' : '';
  /** 상태 줄의 className. 진행 중 문장은 화면에 보이지 않는다. */
  const statusClassName = ['search-row__status', props.request.kind === 'failed' ? 'is-failed' : '', busyAnnouncement ? 'visually-hidden' : ''].filter(Boolean).join(' ');
  /** 다시 시도할 수 있는 실패인지 여부. */
  const retryable = props.request.kind === 'failed' && props.request.retryable;
  /** 다운로드나 다시 시도 버튼을 보일지 여부. 진행 중이거나 다시 해도 실패할 요청이면 숨긴다. */
  const showAction = props.request.kind === 'idle' || props.request.kind === 'done' || retryable;

  return <li className="search-row" data-request={props.request.kind} data-video-id={props.video.videoId}>
    <span className="search-row__frame">
      {/* 썸네일은 같은 동작의 제목 버튼이 키보드와 보조 기술을 맡으므로 포인터 전용 보조 입구로 둔다. */}
      <button aria-hidden="true" className="search-row__thumb" tabIndex={-1} type="button" onClick={() => props.onOpen(props.video.videoId)}>
        <VideoThumbnail fallbackIcon="video" thumbnailUrl={getYoutubeThumbnailUrl(props.video.videoId)} />
        {props.video.duration ? <span className="search-row__duration">{props.video.duration}</span> : null}
      </button>
      {/* 진행 테두리는 보조 기술에 보여야 하므로 aria-hidden인 썸네일 버튼 밖에 둔다. */}
      {props.request.kind === 'busy' ? <ProgressBorder name={`${props.video.title}, 추출 진행률`} progress={props.request.progress} shape={PROGRESS_BORDER_SHAPES.search} /> : null}
    </span>
    <div className="search-row__meta">
      <button className="search-row__title" type="button" onClick={() => props.onOpen(props.video.videoId)}>{props.video.title}</button>
      {props.video.duration ? <span className="visually-hidden">길이 {props.video.duration}</span> : null}
      {props.video.channelName ? <span className="search-row__detail">{props.video.channelName}</span> : null}
      {detail ? <span className="search-row__detail">{detail}</span> : null}
      <span aria-live="polite" className={statusClassName} role="status">{statusText || busyAnnouncement}</span>
    </div>
    <div className="search-row__action">
      {showAction
        ? <button aria-label={`${props.video.title}, ${retryable ? '다시 시도' : '다운로드'}`} className="icon-button" type="button" onClick={() => props.onRequest(props.video.videoId)}><PopupIcon name={retryable ? 'retry' : 'down'} /></button>
        : null}
    </div>
  </li>;
}

/** 검색 상태가 바뀔 때 live region으로 알릴 문장. */
function getSearchAnnouncement(state: PopupSearchState): string {
  if (state.kind === 'permission') return '검색하려면 YouTube 접근을 허용해 주세요';
  if (state.kind === 'loading') return '검색 중';
  if (state.kind === 'results') return `검색 결과 ${state.videos.length}개`;
  if (isNoticeState(state)) return `${SEARCH_NOTICES[state.kind].title}. ${SEARCH_NOTICES[state.kind].reason}`;
  return '';
}
