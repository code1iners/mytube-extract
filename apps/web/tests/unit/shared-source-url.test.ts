import { describe, expect, it } from 'vitest';
import {
  findSharedSourceUrl,
  hasSharedSource,
} from '../../src/app/utils/shared-source-url.util';

describe('shared source URL', () => {
  it('reads a link from the url parameter', () => {
    expect(
      findSharedSourceUrl(
        new URLSearchParams({ url: 'https://youtu.be/dQw4w9WgXcQ?si=share' }),
      ),
    ).toBe('https://youtu.be/dQw4w9WgXcQ?si=share');
  });

  it('finds the YouTube link inside shared text', () => {
    expect(
      findSharedSourceUrl(
        new URLSearchParams({
          text: '이 영상 봐 https://example.com/a https://youtu.be/dQw4w9WgXcQ 재밌어',
          url: '',
        }),
      ),
    ).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('returns null when the shared content has no supported link', () => {
    /** YouTube 링크가 없는 공유. */
    const searchParams = new URLSearchParams({ text: '메모 https://example.com' });

    expect(hasSharedSource(searchParams)).toBe(true);
    expect(findSharedSourceUrl(searchParams)).toBeNull();
    expect(hasSharedSource(new URLSearchParams())).toBe(false);
  });
});
