import { type ChangeEvent, type FormEvent, type RefObject, useEffect, useState } from 'react';
import { type DownloadMode, getYoutubeThumbnailUrl } from '../domain/download-options/download-options';
import { type PopupSearchState, type YoutubeSearchVideo, buildYoutubeSearchPageUrl } from '../domain/youtube-search/youtube-search';
import { type PopupSearchSnapshot } from '../features/popup-download/popup-download-model';
import { ModeToggle, QualityBars, VideoThumbnail } from './popup-controls';
import { PopupIcon } from './popup-icons';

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
  /** 검색칸 ref. 화면을 열면 포커스를 받는다. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** 검색어 제출. */
  onSubmit: (query: string) => void;
  /** 권한 안내에서 허용. 검색칸에 남은 검색어를 함께 넘긴다. */
  onAllowAccess: (query: string) => void;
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
      {state.kind === 'permission' ? null : <div className="search-options">
        <ModeToggle disabled={false} mode={props.mode} onChange={props.onModeChange} />
        <QualityBars disabled={false} mode={props.mode} value={props.quality} onChange={props.onQualityChange} />
      </div>}
      {props.saveProblem ? <p className="stage-problem" role="alert"><PopupIcon name="alert" /><span>{props.saveProblem}</span></p> : null}
    </div>
    {state.kind === 'permission' ? <AccessGuide onAllow={() => props.onAllowAccess(draft)} /> : null}
    {state.kind === 'loading' ? <LoadingRows /> : null}
    {state.kind === 'results' ? <SearchResultList query={props.search.query} videos={state.videos} /> : null}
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
function SearchResultList(props: { /** 결과의 검색어. */ query: string; /** 영상 목록. */ videos: YoutubeSearchVideo[] }) {
  return <>
    <ul aria-label="검색 결과" className="search-list">
      {props.videos.map((video) => <SearchResultRow key={video.videoId} video={video} />)}
    </ul>
    <a className="search-more" href={buildYoutubeSearchPageUrl(props.query)} rel="noreferrer" target="_blank"><PopupIcon name="external" />YouTube에서 더 보기</a>
  </>;
}

/** 검색 결과 한 줄: 길이를 얹은 썸네일, 두 줄까지 보이는 제목, 채널, 조회수와 올린 시기. 모르는 값은 자리를 비우지 않고 뺀다. */
function SearchResultRow(props: { /** 그릴 영상. */ video: YoutubeSearchVideo }) {
  /** 조회수와 올린 시기 한 줄. */
  const detail = [props.video.viewCount, props.video.publishedTime].filter(Boolean).join(' · ');

  return <li className="search-row" data-video-id={props.video.videoId}>
    <span className="search-row__thumb">
      <VideoThumbnail fallbackIcon="video" thumbnailUrl={getYoutubeThumbnailUrl(props.video.videoId)} />
      {props.video.duration ? <span className="search-row__duration"><span className="visually-hidden">길이 </span>{props.video.duration}</span> : null}
    </span>
    <div className="search-row__meta">
      <strong className="search-row__title" title={props.video.title}>{props.video.title}</strong>
      {props.video.channelName ? <span className="search-row__detail">{props.video.channelName}</span> : null}
      {detail ? <span className="search-row__detail">{detail}</span> : null}
    </div>
  </li>;
}

/** 검색 상태가 바뀔 때 live region으로 알릴 문장. */
function getSearchAnnouncement(state: PopupSearchState): string {
  if (state.kind === 'permission') return '검색하려면 YouTube 접근을 허용해 주세요';
  if (state.kind === 'loading') return '검색 중';
  if (state.kind === 'results') return `검색 결과 ${state.videos.length}개`;
  return '';
}
