import { type ChangeEvent, useState } from 'react';
import { type DownloadMode, DOWNLOAD_MODE_LABELS } from '../domain/download-options/download-options';
import { getQualityOptions, getQualityUnit } from '../domain/download-options/quality-options';
import { type PopupIconName, PopupIcon } from './popup-icons';

/** 형식 버튼 정의. */
const MODE_OPTIONS: ReadonlyArray<{ /** 다운로드 형식. */ mode: DownloadMode; /** 형식 아이콘. */ icon: PopupIconName; /** 접근 가능한 이름. */ label: string }> = [
  { icon: 'audio', label: DOWNLOAD_MODE_LABELS.audio, mode: 'audio' },
  { icon: 'video', label: DOWNLOAD_MODE_LABELS.video, mode: 'video' },
];

/** 오디오·비디오 형식 아이콘 두 칸. */
export function ModeToggle(props: { /** 진행 중 잠금 여부. */ disabled: boolean; /** 선택 형식. */ mode: DownloadMode; /** 형식 변경. */ onChange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  return <div aria-label="형식" className="mode-toggle" role="radiogroup">
    {MODE_OPTIONS.map((option) => <label key={option.mode} className="mode-toggle__option">
      <input aria-label={option.label} checked={props.mode === option.mode} disabled={props.disabled} className="visually-hidden-input" name="mode" type="radio" value={option.mode} onChange={props.onChange} />
      <PopupIcon name={option.icon} />
    </label>)}
  </div>;
}

/** 높이가 다른 품질 막대 세 개. 선택한 값 이하의 막대를 채운다. */
export function QualityBars(props: { /** 진행 중 잠금 여부. */ disabled: boolean; /** 현재 형식. */ mode: DownloadMode; /** 선택 품질 값. */ value: string; /** 품질 변경. */ onChange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  /** 현재 형식의 고정 품질 선택지. */
  const options = getQualityOptions(props.mode);
  /** 선택 품질의 순서. */
  const selectedIndex = options.findIndex((option) => String(option) === props.value);
  /** 접근 가능한 이름에 붙일 단위. */
  const unit = getQualityUnit(props.mode);

  return <div aria-label="품질" className="quality-bars" role="radiogroup">
    {options.map((option, index) => <label key={option} className={index <= selectedIndex ? 'quality-bars__option is-filled' : 'quality-bars__option'}>
      <input aria-label={`${option}${unit}`} checked={index === selectedIndex} disabled={props.disabled} className="visually-hidden-input" name="quality" type="radio" value={String(option)} onChange={props.onChange} />
      <i aria-hidden="true" className="quality-bars__bar" />
      <span aria-hidden="true" className="quality-bars__value">{option}</span>
    </label>)}
  </div>;
}

/** 목록에 쓰는 작은 16:9 썸네일. 주소를 모르거나 이미지를 불러오지 못하면 중립 배경과 형식 아이콘을 그린다. */
export function VideoThumbnail(props: { /** 썸네일 주소. 원본 정보가 없는 예전 job이면 null이다. */ thumbnailUrl: string | null; /** 이미지 대신 그릴 아이콘. */ fallbackIcon: PopupIconName }) {
  /** 썸네일 로드 실패 여부. */
  const [failed, setFailed] = useState(false);

  return <span className="video-thumb" data-thumbnail={props.thumbnailUrl && !failed ? 'image' : 'fallback'}>
    {props.thumbnailUrl && !failed
      ? <img alt="" className="video-thumb__image" decoding="async" src={props.thumbnailUrl} onError={() => setFailed(true)} />
      : <PopupIcon name={props.fallbackIcon} />}
  </span>;
}
