import { type YoutubeOverlayAdapter } from '../../adapters/chrome/youtube-overlay';
import { isSupportedYoutubePageUrl } from './youtube-page';

/** Background가 YouTube 탭에 Overlay를 주입할지 판단하고 주입하는 창구. */
export type YoutubeOverlayInjector = {
  /** Popup의 켜기 요청 직후 현재 활성 YouTube 탭에 주입한다. 썸네일 버튼이 켜져 있지 않으면 실패한다. */
  injectActiveYoutubeTabsOrThrow(): Promise<void>;
  /** service worker 시작 때 썸네일 버튼이 켜져 있으면 현재 활성 YouTube 탭에 주입한다. */
  injectActiveYoutubeTabs(): Promise<void>;
  /** 탭 이동·새로고침 때 썸네일 버튼이 켜져 있으면 그 탭에 주입한다. 권한이 있어도 설정이 꺼져 있으면 주입하지 않는다. */
  injectTabIfEnabled(tabId: number, pageUrl: string | undefined): Promise<void>;
};

/** Overlay 주입기 dependency. */
export type YoutubeOverlayInjectorDependencies = {
  /** 썸네일 버튼 켜짐 상태(설정과 권한 모두). 주입할 때마다 다시 읽어 끄기·권한 취소를 바로 반영한다. */
  permission: Pick<YoutubeOverlayAdapter, 'isEnabled'>;
  /** 현재 활성 탭 목록을 읽는다. */
  queryActiveTabs(): Promise<chrome.tabs.Tab[]>;
  /** 지정한 탭에 Overlay script를 주입한다. */
  injectScript(tabId: number): Promise<void>;
};

/** Overlay 주입기를 만든다. */
export function createYoutubeOverlayInjector(
  dependencies: YoutubeOverlayInjectorDependencies,
): YoutubeOverlayInjector {
  /** 활성 탭 중 지원 YouTube 페이지에 주입한다. */
  async function injectIntoActiveYoutubeTabs(): Promise<void> {
    /** 현재 활성 탭 목록. */
    const tabs = await dependencies.queryActiveTabs();

    await Promise.all(
      tabs
        .filter(
          (tab): tab is chrome.tabs.Tab & { id: number } =>
            typeof tab.id === 'number' && isSupportedYoutubePageUrl(tab.url),
        )
        .map((tab) => dependencies.injectScript(tab.id)),
    );
  }

  return {
    async injectActiveYoutubeTabsOrThrow() {
      if (!(await dependencies.permission.isEnabled())) {
        throw new Error('썸네일 버튼이 켜져 있지 않아요.');
      }

      await injectIntoActiveYoutubeTabs();
    },
    async injectActiveYoutubeTabs() {
      if (await dependencies.permission.isEnabled()) {
        await injectIntoActiveYoutubeTabs();
      }
    },
    async injectTabIfEnabled(tabId, pageUrl) {
      if (!isSupportedYoutubePageUrl(pageUrl)) {
        return;
      }

      if (await dependencies.permission.isEnabled()) {
        await dependencies.injectScript(tabId);
      }
    },
  };
}
