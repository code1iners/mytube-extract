import { normalizeApiBaseUrl } from '../../domain/download-options/download-options';

/** API base URL에서 health check URL을 만든다. */
export function buildHealthUrl(apiBaseUrl: string): string {
  return buildApiUrl(apiBaseUrl, '/health');
}

/** 다운로드 job 생성 요청 URL을 만든다. */
export function buildDownloadJobsUrl(apiBaseUrl: string): string {
  return buildApiUrl(apiBaseUrl, '/downloads');
}

/** 다운로드 job 상태 조회 URL을 만든다. */
export function buildDownloadJobUrl(apiBaseUrl: string, jobId: string): string {
  return buildApiUrl(apiBaseUrl, `/downloads/${jobId}`);
}

/** 정규화된 API base URL에 endpoint path를 이어붙인다. */
function buildApiUrl(apiBaseUrl: string, path: string): string {
  /** 정규화된 API base URL. */
  const normalizedApiBaseUrl = normalizeApiBaseUrl(apiBaseUrl);

  return `${normalizedApiBaseUrl}${path}`;
}
