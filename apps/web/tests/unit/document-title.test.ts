import { describe, expect, it } from 'vitest';
import { createDocumentTitle } from '../../src/app/utils/document-title.util';

describe('document title', () => {
  it('names the current route', () => {
    expect(createDocumentTitle('/history')).toBe('요청 내역 · MyTube Extract');
    expect(createDocumentTitle('/unknown')).toBe('MyTube Extract');
  });

  it.each([
    [{ displayStatus: 'queued', progress: 0 }, '대기 중'],
    [{ displayStatus: 'processing', progress: null }, '처리 중'],
    [{ displayStatus: 'processing', progress: 42 }, '42%'],
    [{ displayStatus: 'processing', progress: 100 }, '마무리 중'],
    [{ displayStatus: 'completed', progress: 100 }, '완료'],
    [{ displayStatus: 'failed', progress: 30 }, '실패'],
  ] as const)('puts the state of %o first', (job, label) => {
    expect(createDocumentTitle('/video', job)).toBe(
      `${label} · 영상 추출 · MyTube Extract`,
    );
  });
});
