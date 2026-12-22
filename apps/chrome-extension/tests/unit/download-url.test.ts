import { describe, expect, it } from 'vitest';
import {
  mergeStoredDownloadOptions,
  normalizeApiBaseUrl,
  normalizeSourceUrl,
} from '../../src/domain/download-options/download-options';
import {
  buildDownloadJobUrl,
  buildDownloadJobsUrl,
  buildDownloadUrl,
  buildHealthUrl,
} from '../../src/services/mytube-extract/download-url';
import {
  LOCAL_API_BASE_URL,
  resolveDefaultApiBaseUrl,
} from '../../src/shared/constants';

describe('download URL behavior', () => {
  it('uses port 5011 as the local API default', () => {
    expect(LOCAL_API_BASE_URL).toBe('http://127.0.0.1:5011');
  });

  it('normalizes API base URLs before building download URLs', () => {
    expect(normalizeApiBaseUrl(' http://127.0.0.1:3030/ ')).toBe('http://127.0.0.1:3030');
  });

  it('normalizes source URLs before building download URLs', () => {
    expect(normalizeSourceUrl(' https://www.youtube.com/watch?v=abc123_DEF0 ')).toBe(
      'https://www.youtube.com/watch?v=abc123_DEF0',
    );
    expect(normalizeSourceUrl('https://youtube.com/watch?v=abc123_DEF0&t=10s')).toBe(
      'https://youtube.com/watch?v=abc123_DEF0&t=10s',
    );
    expect(normalizeSourceUrl('https://youtu.be/abc123_DEF0')).toBe(
      'https://www.youtube.com/watch?v=abc123_DEF0',
    );
    expect(normalizeSourceUrl('https://www.youtube.com/shorts/abc123_DEF0')).toBe(
      'https://www.youtube.com/watch?v=abc123_DEF0',
    );
  });

  it.each([
    'https://www.youtube.com/live/abc123_DEF0?si=share',
    'https://m.youtube.com/watch?v=abc123_DEF0',
    'https://music.youtube.com/watch?v=abc123_DEF0&si=share',
  ])('normalizes %s to a www.youtube.com watch URL', (sourceUrl) => {
    expect(normalizeSourceUrl(sourceUrl)).toBe('https://www.youtube.com/watch?v=abc123_DEF0');
  });

  it('builds an audio download URL with optional query values', () => {
    expect(
      buildDownloadUrl({
        apiBaseUrl: 'http://127.0.0.1:3030',
        bitrate: '320',
        filename: 'sample audio',
        mode: 'audio',
        resolution: '',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      }),
    ).toBe(
      'http://127.0.0.1:3030/audio?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc123_DEF0&filename=sample+audio&bitrate=320',
    );
  });

  it('builds a video download URL and omits empty optional query values', () => {
    expect(
      buildDownloadUrl({
        apiBaseUrl: 'http://127.0.0.1:3030/',
        bitrate: '',
        filename: '',
        mode: 'video',
        resolution: '',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      }),
    ).toBe('http://127.0.0.1:3030/video?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc123_DEF0');
  });

  it('builds the API health URL from the same base URL normalization', () => {
    expect(buildHealthUrl('http://127.0.0.1:3030/')).toBe('http://127.0.0.1:3030/health');
  });

  it('builds download job collection and item URLs from the same base URL normalization', () => {
    expect(buildDownloadJobsUrl('http://127.0.0.1:3030/')).toBe(
      'http://127.0.0.1:3030/downloads',
    );
    expect(buildDownloadJobUrl('http://127.0.0.1:3030/', 'job-1')).toBe(
      'http://127.0.0.1:3030/downloads/job-1',
    );
  });

  it('keeps storage compatibility while ignoring saved API, source URLs and filenames', () => {
    expect(
      mergeStoredDownloadOptions({
        apiBaseUrl: 'http://127.0.0.1:3030',
        filename: 'saved',
        mode: 'video',
        sourceUrl: 'https://example.com/private',
      } as never),
    ).toMatchObject({
      apiBaseUrl: 'https://mytube-extract-api.codeliners.cc',
      filename: '',
      mode: 'video',
      sourceUrl: '',
    });
    expect(mergeStoredDownloadOptions({ mode: 'invalid' as never }).mode).toBe('audio');
  });

  it('resolves API base URLs from WXT environment values', () => {
    expect(resolveDefaultApiBaseUrl(' http://127.0.0.1:3030 ')).toBe('http://127.0.0.1:3030');
    expect(resolveDefaultApiBaseUrl(undefined)).toBe('https://mytube-extract-api.codeliners.cc');
  });

  it('rejects unsupported API protocols and invalid download inputs', () => {
    expect(() => normalizeApiBaseUrl('ftp://127.0.0.1')).toThrow(
      'API 주소는 http 또는 https여야 해요.',
    );
    expect(() =>
      buildDownloadUrl({
        apiBaseUrl: 'http://127.0.0.1:3030',
        bitrate: '',
        filename: '',
        mode: 'audio',
        resolution: '',
        sourceUrl: 'not-a-url',
      }),
    ).toThrow('올바른 원본 주소가 필요해요.');
    expect(() => normalizeSourceUrl('ftp://www.youtube.com/watch?v=abc123_DEF0')).toThrow(
      '지원하는 YouTube 영상 주소가 필요해요.',
    );
    expect(() => normalizeSourceUrl('https://example.com/watch?v=abc123_DEF0')).toThrow(
      '지원하는 YouTube 영상 주소가 필요해요.',
    );
    expect(() => normalizeSourceUrl('https://youtu.be/invalid')).toThrow(
      '지원하는 YouTube 영상 주소가 필요해요.',
    );
    expect(() => normalizeSourceUrl('https://www.youtube.com/shorts/invalid')).toThrow(
      '지원하는 YouTube 영상 주소가 필요해요.',
    );
  });
});
