import { isSupportedYoutubeUrl } from '../../domain/download-request/download-request';

/** 공유로 전달되는 query 이름. Android는 링크를 url 대신 text에 넣기도 한다. */
const SHARED_SOURCE_PARAMS = ['url', 'text'] as const;

/** 공유받은 query가 있는지 확인한다. */
export function hasSharedSource(searchParams: URLSearchParams) {
  return SHARED_SOURCE_PARAMS.some((name) => searchParams.has(name));
}

/** 공유받은 문구에서 지원하는 첫 YouTube 주소를 찾는다. 없으면 null이다. */
export function findSharedSourceUrl(searchParams: URLSearchParams) {
  /** 공유 문구에 들어 있는 모든 링크. */
  const links = SHARED_SOURCE_PARAMS.flatMap(
    (name) => searchParams.get(name)?.match(/https?:\/\/\S+/g) ?? [],
  );

  return links.find(isSupportedYoutubeUrl) ?? null;
}
