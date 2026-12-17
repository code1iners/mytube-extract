import { describe, expect, it } from 'vitest';
import { type DownloadJob } from '../../src/domain/download-job/download-job';
import { deriveJobProgress, SUBMITTING_PROGRESS } from '../../src/domain/download-job/job-progress';

/** 검사용 job에서 진행 표시에 쓰는 필드만 채운다. */
function progressOf(status: DownloadJob['status'], progress: number | null, displayStatus: DownloadJob['displayStatus'] = status) {
  return deriveJobProgress({ displayStatus, progress, status });
}

describe('job progress display', () => {
  it('runs a short line for a queued job whatever progress the server reports', () => {
    expect(progressOf('queued', 0)).toEqual({ border: { kind: 'running' }, label: '대기 중' });
    expect(progressOf('queued', null)).toEqual({ border: { kind: 'running' }, label: '대기 중' });
  });

  it('runs a short line while the processing progress is unknown, still labelled as waiting', () => {
    expect(progressOf('processing', null)).toEqual({ border: { kind: 'running' }, label: '대기 중' });
  });

  it.each([0, 1, 42, 99])('fills the border up to the real value %i while receiving', (percent) => {
    expect(progressOf('processing', percent)).toEqual({ border: { kind: 'filled', percent }, label: '받는 중' });
  });

  it('runs a short line again once everything is received and the server is still wrapping up', () => {
    expect(progressOf('processing', 100)).toEqual({ border: { kind: 'running' }, label: '마무리 중' });
  });

  it('keeps the fill inside 0 to 99 even if the server reports an out-of-range or fractional value', () => {
    expect(progressOf('processing', -5)).toEqual({ border: { kind: 'filled', percent: 0 }, label: '받는 중' });
    expect(progressOf('processing', 42.9)).toEqual({ border: { kind: 'filled', percent: 42 }, label: '받는 중' });
    expect(progressOf('processing', 250)).toEqual({ border: { kind: 'running' }, label: '마무리 중' });
    expect(progressOf('processing', Number.NaN)).toEqual({ border: { kind: 'running' }, label: '대기 중' });
  });

  it('shows no border for a completed job and labels it done', () => {
    expect(progressOf('completed', 100)).toEqual({ border: { kind: 'none' }, label: '완료' });
  });

  it('shows no border and no label for failed and expired jobs', () => {
    expect(progressOf('failed', null)).toEqual({ border: { kind: 'none' }, label: null });
    expect(progressOf('completed', 100, 'expired')).toEqual({ border: { kind: 'none' }, label: null });
  });

  it('runs a short line while a request is still being sent and no job exists yet', () => {
    expect(SUBMITTING_PROGRESS).toEqual({ border: { kind: 'running' }, label: '서버 확인 중' });
  });
});
