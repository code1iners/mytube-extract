import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DownloadJob } from '../../src/domain/download-job/download-job';
import { DEFAULT_DOWNLOAD_OPTIONS } from '../../src/domain/download-options/download-options';
import { createYoutubeOverlayAdapter } from '../../src/adapters/chrome/youtube-overlay';
import {
  YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY,
  YOUTUBE_OVERLAY_SETTING_STORAGE_KEY,
} from '../../src/adapters/chrome/youtube-overlay-setting';
import {
  type StoredPopupSearch,
  type YoutubeSearchResult,
  type YoutubeSearchVideo,
} from '../../src/domain/youtube-search/youtube-search';
import { DownloadJobSubmitError } from '../../src/adapters/chrome/download-jobs-bridge';
import {
  type PopupDownloadModelDependencies,
  createPopupDownloadModel,
} from '../../src/features/popup-download/popup-download-model';

/** 테스트에서 dependency 일부만 골라 override할 수 있게 각 dependency 내부까지 partial로 만든다. */
type PopupDownloadModelDependencyOverrides = {
  [Key in keyof PopupDownloadModelDependencies]?: Partial<PopupDownloadModelDependencies[Key]>;
};

/** 테스트용 완료 job을 만든다. */
function createCompletedJob(overrides: Partial<DownloadJob> = {}): DownloadJob {
  return {
    createdAt: '2026-06-24T05:32:00.000Z',
    displayStatus: 'completed',
    downloadUrl: 'https://mytube-extract-api.codeliners.cc/downloads/job-1/file',
    errorCode: null,
    jobId: 'job-1',
    message: '추출이 완료되었습니다.',
    progress: 100,
    quality: '192',
    retentionDays: 7,
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    status: 'completed',
    title: null,
    type: 'audio',
    ...overrides,
  };
}

/** 테스트용 job 상태를 만든다. */
function createJob(overrides: Partial<DownloadJob> = {}): DownloadJob {
  return {
    createdAt: '2026-06-24T05:32:00.000Z',
    displayStatus: 'queued',
    downloadUrl: null,
    errorCode: null,
    jobId: 'job-1',
    message: '요청이 접수되어 대기 중입니다.',
    progress: 0,
    quality: '192',
    retentionDays: 7,
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    status: 'queued',
    title: null,
    type: 'audio',
    ...overrides,
  };
}

/** 실제 Overlay adapter가 쓰는 Chrome 권한·저장소·메시지 API를 메모리로 흉내 낸다. */
function createFakeOverlayChrome({
  permissionGranted,
  storedSetting,
}: {
  /** 처음 YouTube 접근 권한 상태. */
  permissionGranted: boolean;
  /** 처음 저장된 썸네일 버튼 설정. 없으면 설정값이 없는 설치다. */
  storedSetting?: boolean;
}) {
  /** 현재 권한. */
  let granted = permissionGranted;
  /** 저장된 썸네일 버튼 설정. */
  let setting = storedSetting;
  /** 저장된 켜기 요청 시각. */
  let enableRequestedAt: number | undefined;

  return {
    permissions: {
      contains: vi.fn((_permissions: unknown, callback: (result: boolean) => void) => callback(granted)),
      remove: vi.fn(),
      request: vi.fn((_permissions: unknown, callback: (result: boolean) => void) => {
        granted = true;
        callback(true);
      }),
    },
    runtime: {
      lastError: null,
      sendMessage: vi.fn((_message: unknown, callback: (response: { ok: boolean }) => void) => callback({ ok: true })),
    },
    storage: {
      local: {
        get: vi.fn((_keys: unknown, callback: (items: Record<string, unknown>) => void) =>
          callback({
            ...(setting === undefined ? {} : { [YOUTUBE_OVERLAY_SETTING_STORAGE_KEY]: setting }),
            ...(enableRequestedAt === undefined ? {} : { [YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY]: enableRequestedAt }),
          }),
        ),
        remove: vi.fn((_key: string, callback: () => void) => {
          enableRequestedAt = undefined;
          callback();
        }),
        set: vi.fn((items: Record<string, unknown>, callback: () => void) => {
          if (YOUTUBE_OVERLAY_SETTING_STORAGE_KEY in items) {
            setting = items[YOUTUBE_OVERLAY_SETTING_STORAGE_KEY] as boolean;
          }

          if (YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY in items) {
            enableRequestedAt = items[YOUTUBE_OVERLAY_ENABLE_REQUESTED_AT_STORAGE_KEY] as number;
          }

          callback();
        }),
      },
    },
    __isPermissionGranted: () => granted,
    __revokePermission: () => {
      granted = false;
    },
  } as unknown as typeof chrome & {
    /** 현재 권한 보유 여부. */
    __isPermissionGranted(): boolean;
    /** Chrome 확장 프로그램 설정에서 권한을 취소한 것처럼 만든다. */
    __revokePermission(): void;
  };
}

/** 테스트용 model dependency를 만든다. */
function createDependencies(
  overrides: PopupDownloadModelDependencyOverrides = {},
): PopupDownloadModelDependencies {
  /** 저장된 다운로드 옵션. */
  const savedOptions = {
    ...DEFAULT_DOWNLOAD_OPTIONS,
  };

  // 각 dependency를 개별적으로 병합한다 — override가 downloadJobs 등 하나를
  // 통째로 대체하면, 그 인터페이스에 메서드가 늘어날 때마다 모든 override 자리를
  // 따라다니며 고쳐야 하기 때문이다 (Shotgun Surgery).
  return {
    storage: {
      loadOptions: vi.fn().mockResolvedValue(savedOptions),
      saveOptions: vi.fn().mockResolvedValue(undefined),
      ...overrides.storage,
    },
    downloadJobs: {
      getJobs: vi.fn().mockResolvedValue([]),
      subscribeJobs: vi.fn().mockReturnValue(() => {}),
      getLatestJob: vi.fn().mockResolvedValue(null),
      submitJob: vi.fn().mockResolvedValue(createCompletedJob()),
      subscribeLatestJob: vi.fn().mockReturnValue(() => {}),
      ...overrides.downloadJobs,
    },
    // 기본 활성 탭은 YouTube가 아닌 페이지다. 현재 탭 자동 지정이 필요한 테스트만 YouTube 탭을 주입한다.
    tabs: {
      getCurrentTab: vi
        .fn()
        .mockResolvedValue({ title: '예시 페이지', url: 'https://example.com/' }),
      ...overrides.tabs,
    },
    youtubeOverlay: {
      hasPermission: vi.fn().mockResolvedValue(false),
      isEnabled: vi.fn().mockResolvedValue(false),
      requestAndEnable: vi.fn().mockResolvedValue(true),
      requestPermission: vi.fn().mockResolvedValue(true),
      disable: vi.fn().mockResolvedValue(undefined),
      ...overrides.youtubeOverlay,
    },
    downloads: {
      startDownload: vi.fn().mockResolvedValue(1),
      ...overrides.downloads,
    },
    youtubeSearch: {
      search: vi.fn().mockResolvedValue({ kind: 'empty' }),
      ...overrides.youtubeSearch,
    },
    searchSession: createFakeSearchSession(overrides.searchSession),
  };
}

/** 브라우저 세션 저장소를 메모리로 흉내 낸다. 같은 저장소를 넘기면 Popup을 닫았다 다시 연 것과 같다. */
function createFakeSearchSession(overrides: Partial<PopupDownloadModelDependencies['searchSession']> = {}) {
  /** 저장된 마지막 검색. */
  let stored: StoredPopupSearch | null = null;

  return {
    load: vi.fn(() => Promise.resolve(stored)),
    save: vi.fn((search: StoredPopupSearch) => {
      stored = search;
      return Promise.resolve();
    }),
    ...overrides,
  };
}

describe('popup download model', () => {
  it.each([
    ['watch', 'https://www.youtube.com/watch?v=abc123_DEF0&t=30s', 'https://www.youtube.com/watch?v=abc123_DEF0&t=30s'],
    ['Shorts', 'https://www.youtube.com/shorts/abc123_DEF0', 'https://www.youtube.com/watch?v=abc123_DEF0'],
    ['youtu.be', 'https://youtu.be/abc123_DEF0', 'https://www.youtube.com/watch?v=abc123_DEF0'],
  ])('puts the active %s tab video on the stage as the source when the popup opens', async (_format, tabUrl, sourceUrl) => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi.fn().mockResolvedValue({ title: '(3) 서울 공연 풀버전 - YouTube', url: tabUrl }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      options: { sourceUrl },
      stageSource: {
        kind: 'tab',
        thumbnailUrl: 'https://i.ytimg.com/vi/abc123_DEF0/hqdefault.jpg',
        title: '서울 공연 풀버전',
        videoId: 'abc123_DEF0',
      },
      status: { kind: 'ready' },
    });
  });

  it('leaves the stage title unknown when the YouTube tab title has nothing but the suffix', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: 'YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot().stageSource).toMatchObject({ kind: 'tab', title: null });
  });

  it('shows an empty paste stage and locks submit on a tab that is not a YouTube video', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: 'YouTube', url: 'https://www.youtube.com/feed/subscriptions' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      options: { sourceUrl: '' },
      stageSource: { kind: 'empty' },
      status: { kind: 'missing-source-url' },
    });
  });

  it('falls back to the empty paste stage when the active tab cannot be read', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi.fn().mockRejectedValue(new Error('탭을 읽지 못했습니다.')),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      stageSource: { kind: 'empty' },
      status: { kind: 'missing-source-url' },
    });
  });

  it('marks a pasted address that is not a supported YouTube video as invalid and locks submit', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://vimeo.com/76979871');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      stageSource: { input: 'https://vimeo.com/76979871', kind: 'invalid' },
      status: { kind: 'invalid-source-url' },
    });
  });

  it('puts a valid pasted address on the stage with the video ID standing in for the unknown title', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://youtu.be/xyz789_GHI1');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stageSource: {
        kind: 'pasted',
        thumbnailUrl: 'https://i.ytimg.com/vi/xyz789_GHI1/hqdefault.jpg',
        title: null,
        videoId: 'xyz789_GHI1',
      },
    });
  });

  it('replaces the tab video on the stage when a different video address is pasted', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: '탭 영상 - YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=xyz789_GHI1');

    expect(model.getSnapshot().stageSource).toMatchObject({
      kind: 'pasted',
      title: null,
      videoId: 'xyz789_GHI1',
    });
  });

  it('keeps an address the user already entered when the active tab read finishes later', async () => {
    /** 활성 탭 읽기를 늦추는 resolve 함수. */
    let resolveTab: (tab: { title: string; url: string }) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi.fn(
          () =>
            new Promise<{ title: string; url: string }>((resolve) => {
              resolveTab = resolve;
            }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    const initialize = model.initialize();

    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=xyz789_GHI1');
    await vi.waitFor(() => expect(dependencies.tabs.getCurrentTab).toHaveBeenCalled());
    resolveTab({ title: '탭 영상 - YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' });
    await initialize;

    expect(model.getSnapshot()).toMatchObject({
      options: { sourceUrl: 'https://www.youtube.com/watch?v=xyz789_GHI1' },
      stageSource: { kind: 'pasted', videoId: 'xyz789_GHI1' },
    });
  });

  it('does not store the source URL picked from the tab while still storing format and quality', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: '탭 영상 - YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=xyz789_GHI1');

    expect(dependencies.storage.saveOptions).not.toHaveBeenCalled();

    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '1080');

    expect(dependencies.storage.saveOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'video', resolution: '1080' }),
    );
  });

  it('submits the tab video picked on open without any extra step', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: '탭 영상 - YouTube', url: 'https://youtu.be/abc123_DEF0' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
    );
    expect(model.getSnapshot().status).toMatchObject({ kind: 'download-started' });
  });

  it('enables download when a valid source URL is entered on any page', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      status: {
        kind: 'ready',
        message: '추출할 주소가 준비됐어요.',
      },
    });
  });

  it('does not persist source URLs while keeping the entered URL ready', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      storage: {
        loadOptions: vi.fn().mockResolvedValue(DEFAULT_DOWNLOAD_OPTIONS),
        saveOptions: vi.fn().mockRejectedValue(new Error('storage unavailable')),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    expect(dependencies.storage.saveOptions).not.toHaveBeenCalled();
    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      status: {
        kind: 'ready',
        message: '추출할 주소가 준비됐어요.',
      },
    });
  });

  it('disables download when source URL is invalid', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'not-a-url');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      status: {
        kind: 'invalid-source-url',
        message: 'YouTube 영상 주소가 아니에요. 주소를 확인해 주세요.',
      },
    });
  });

  it('keeps a reopened in-progress job of another video out of an empty stage', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        getJobs: vi
          .fn()
          .mockResolvedValue([
            createJob({ message: '영상을 다운로드하고 있습니다.', status: 'processing' }),
          ]),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    // 무대에 영상이 없으므로 진행 job은 최근 요청에만 남고 무대는 붙여넣기 칸 그대로다.
    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      downloading: true,
      stagePhase: 'idle',
      status: { kind: 'missing-source-url' },
    });
  });

  it('does not replay a job that failed before the popup opened and allows a new request', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        getJobs: vi
          .fn()
          .mockResolvedValue([
            createJob({ message: '로그인이 필요한 영상입니다.', status: 'failed' }),
          ]),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({
      downloading: false,
      stagePhase: 'idle',
    });

    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stagePhase: 'idle',
      status: { kind: 'ready' },
    });
  });

  it('does not show an expired completed job as a successful download on the stage', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createCompletedJob({
            displayStatus: 'expired',
            downloadUrl: null,
            message: '보관 기간이 지났습니다. 다시 생성해 주세요.',
          }),
        ]),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      downloading: false,
      stagePhase: 'idle',
      status: { kind: 'ready' },
    });
  });

  it('updates the snapshot when background pushes a job change without a new submit', async () => {
    /** background가 저장한 최근 job 구독 listener. */
    let latestJobListener: ((jobs: DownloadJob[]) => void) | undefined;
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        subscribeJobs: vi.fn().mockImplementation((listener) => {
          latestJobListener = listener;

          return () => {};
        }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    latestJobListener?.([
      createJob({ message: '영상을 다운로드하고 있습니다.', status: 'processing' }),
    ]);

    expect(model.getSnapshot()).toMatchObject({
      downloading: true,
      stagePhase: 'processing',
      status: {
        kind: 'job-processing',
        message: '받는 중',
      },
    });
  });

  it('does not let a late submit response overwrite a status the background subscription already pushed', async () => {
    /** background가 저장한 최근 job 구독 listener. */
    let latestJobListener: ((jobs: DownloadJob[]) => void) | undefined;
    /** job 제출 응답을 늦추는 resolve 함수. */
    let resolveSubmit: (job: DownloadJob) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi.fn(
          () =>
            new Promise<DownloadJob>((resolve) => {
              resolveSubmit = resolve;
            }),
        ),
        subscribeJobs: vi.fn().mockImplementation((listener) => {
          latestJobListener = listener;

          return () => {};
        }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    const submit = model.submitDownload();

    // storage 구독이 먼저 completed 상태를 반영한다 — 예를 들어 service worker가 느리게
    // 응답을 돌려주는 동안 폴링이 이미 완료 상태까지 진행된 경우다.
    latestJobListener?.([createCompletedJob()]);

    // 제출 응답을 기다리는 동안 무대는 서버 확인 단계로 남는다.
    expect(model.getSnapshot().stagePhase).toBe('checking');

    // 뒤늦게 도착한 제출 응답은 같은 job의 초기(queued) 상태이므로 무시되어야 한다.
    resolveSubmit(createJob({ message: '요청이 대기 중입니다.', status: 'queued' }));
    await submit;

    expect(model.getSnapshot().status).toMatchObject({ kind: 'download-started' });
  });

  it('creates a download job against the production API base URL when no WXT environment override exists', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({
        apiBaseUrl: 'https://mytube-extract-api.codeliners.cc',
        localFilename: 'abc123_DEF0.mp3',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        mode: 'audio',
      }),
    );
  });

  it('submits a job once for duplicate submits while the first is still pending', async () => {
    /** job 제출 완료를 늦추는 resolve 함수. */
    let resolveSubmit: (job: DownloadJob) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi.fn(
          () =>
            new Promise<DownloadJob>((resolve) => {
              resolveSubmit = resolve;
            }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    /** 첫 번째 다운로드 submit. */
    const firstSubmit = model.submitDownload();
    /** 중복 다운로드 submit. */
    const secondSubmit = model.submitDownload();

    resolveSubmit(createCompletedJob());
    await Promise.all([firstSubmit, secondSubmit]);

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
    expect(model.getSnapshot().status).toMatchObject({
      kind: 'download-started',
      message: '다운로드를 시작했어요',
    });
  });

  it('uses the submitted options while the job submission is pending', async () => {
    /** job 제출 완료를 늦추는 resolve 함수. */
    let resolveSubmit: (job: DownloadJob) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi.fn(
          () =>
            new Promise<DownloadJob>((resolve) => {
              resolveSubmit = resolve;
            }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    /** 제출 시점의 다운로드 요청. */
    const submit = model.submitDownload();

    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=changed_ID1');
    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '720');
    resolveSubmit(createCompletedJob());
    await submit;

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        mode: 'audio',
      }),
    );
  });

  it('shows the background failure message when job submission fails', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi.fn().mockRejectedValue(new Error('Server is unavailable.')),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      status: {
        kind: 'download-failed',
        message: 'Server is unavailable.',
      },
    });
  });

  it('reflects queued and processing job status live via the background job subscription', async () => {
    /** background가 저장한 최근 job 구독 listener. */
    let latestJobListener: ((jobs: DownloadJob[]) => void) | undefined;
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi
          .fn()
          .mockResolvedValue(createJob({ message: '요청이 대기 중입니다.', status: 'queued' })),
        subscribeJobs: vi.fn().mockImplementation((listener) => {
          latestJobListener = listener;

          return () => {};
        }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.submitDownload();

    expect(model.getSnapshot().status).toMatchObject({
      kind: 'job-queued',
      message: '대기 중',
    });

    latestJobListener?.([
      createJob({ message: '영상을 다운로드하고 있습니다.', status: 'processing' }),
    ]);

    expect(model.getSnapshot().status).toMatchObject({
      kind: 'job-processing',
      message: '받는 중',
    });

    latestJobListener?.([createCompletedJob()]);

    expect(model.getSnapshot().status).toMatchObject({
      kind: 'download-started',
      message: '다운로드를 시작했어요',
    });
  });

  it('shows the job failure reason on the existing error screen', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        submitJob: vi.fn().mockRejectedValue(new Error('로그인이 필요한 영상입니다.')),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      status: {
        kind: 'download-failed',
        message: '로그인이 필요한 영상입니다.',
      },
    });
  });

  it('returns a completed popup to its request settings without clearing the URL', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.submitDownload();
    await model.returnToForm();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      downloading: false,
      options: {
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      },
      status: {
        kind: 'ready',
      },
    });
  });

  it('updates options, submits the user-entered filename, and preserves video mode quality', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.updateOption('filename', 'my clip');
    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '720');
    await model.submitDownload();

    expect(dependencies.storage.saveOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'video',
        resolution: '720',
      }),
    );
    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({
        localFilename: 'my clip.mp4',
        quality: '720',
        mode: 'video',
      }),
    );
  });

  it('sanitizes the user-entered filename before submitting the job', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');
    await model.updateOption('filename', '../etc/passwd\r\n');
    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({
        localFilename: '.. etc passwd.mp3',
      }),
    );
  });

  it('keeps multiple job states independently while allowing a new request during processing', async () => {
    /** background가 저장한 최근 job 목록 listener. */
    let jobsListener: ((jobs: DownloadJob[]) => void) | undefined;
    /** 오래된 대기 job. */
    const firstJob = createJob({
      createdAt: '2026-06-24T05:32:00.000Z',
      jobId: 'job-1',
      status: 'queued',
    });
    /** 다른 영상의 최신 처리 중 job. */
    const secondJob = createJob({
      createdAt: '2026-06-24T05:33:00.000Z',
      jobId: 'job-2',
      message: '두 번째 영상을 처리하고 있습니다.',
      sourceUrl: 'https://www.youtube.com/watch?v=second_VID1',
      status: 'processing',
    });
    /** Popup model dependency. */
    const dependencies = createDependencies({
      downloadJobs: {
        subscribeJobs: vi.fn().mockImplementation((listener) => {
          jobsListener = listener;

          return () => {};
        }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=third_VID01');
    jobsListener?.([secondJob, firstJob]);

    // 무대 영상과 다른 영상들이 진행 중이어도 무대 영상은 새로 요청할 수 있다.
    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      downloading: true,
      jobs: [secondJob, firstJob],
      stagePhase: 'idle',
    });

    const secondCompletedJob = createCompletedJob({
      createdAt: secondJob.createdAt,
      jobId: secondJob.jobId,
      message: '두 번째 영상 추출이 완료되었습니다.',
      sourceUrl: secondJob.sourceUrl,
    });
    jobsListener?.([secondCompletedJob, firstJob]);

    expect(model.getSnapshot().jobs).toEqual([secondCompletedJob, firstJob]);
    expect(model.getSnapshot().jobs.find((job) => job.jobId === 'job-1')?.status).toBe('queued');
    expect(model.getSnapshot().downloading).toBe(true);
  });
});

/** 무대 테스트에 쓰는 YouTube 영상 탭 주소. */
const STAGE_VIDEO_URL = 'https://www.youtube.com/watch?v=abc123_DEF0';
/** 무대 영상과 다른 영상 주소. */
const OTHER_VIDEO_URL = 'https://www.youtube.com/watch?v=other_VID01';

/** 무대 영상 탭에서 열린 Popup model과 job 구독 listener를 만든다. */
function createStageModel(overrides: PopupDownloadModelDependencyOverrides = {}) {
  /** Background가 저장한 최근 job 목록 listener. */
  let jobsListener: (jobs: DownloadJob[]) => void = () => {};
  /** Popup model dependency. */
  const dependencies = createDependencies({
    ...overrides,
    downloadJobs: {
      subscribeJobs: vi.fn().mockImplementation((listener) => {
        jobsListener = listener;

        return () => {};
      }),
      ...overrides.downloadJobs,
    },
    tabs: {
      getCurrentTab: vi.fn().mockResolvedValue({ title: '무대 영상 - YouTube', url: STAGE_VIDEO_URL }),
      ...overrides.tabs,
    },
  });

  return {
    dependencies,
    model: createPopupDownloadModel(dependencies),
    pushJobs: (jobs: DownloadJob[]) => jobsListener(jobs),
  };
}

/** 응답을 직접 정하는 job 제출 함수를 만든다. */
function createDeferredSubmit() {
  /** 제출 응답 resolve 함수. */
  let resolveSubmit: (job: DownloadJob) => void = () => {};
  /** 가짜 job 제출 함수. */
  const submitJob = vi.fn(
    () =>
      new Promise<DownloadJob>((resolve) => {
        resolveSubmit = resolve;
      }),
  );

  return { resolve: (job: DownloadJob) => resolveSubmit(job), submitJob };
}

describe('popup settings and thumbnail button permission', () => {
  it('opens the settings view and returns to the stage', async () => {
    /** Popup download model. */
    const model = createPopupDownloadModel(createDependencies());

    await model.initialize();
    model.openView('settings');

    expect(model.getSnapshot().view).toBe('settings');

    model.openView('main');

    expect(model.getSnapshot().view).toBe('main');
  });

  it('turns the thumbnail button on through checking, off, requesting and on with matching header dots', async () => {
    /** 권한 요청을 사용자가 Chrome 창에서 답할 때까지 붙잡아 둔다. */
    let answerPermissionRequest: (granted: boolean) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: {
        requestAndEnable: vi.fn(
          () => new Promise<boolean>((resolve) => {
            answerPermissionRequest = resolve;
          }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ indicator: 'off', status: 'checking' });

    await model.initialize();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'disabled' });

    /** 진행 중인 켜기 요청. */
    const activation = model.activateYoutubeOverlay();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'requesting' });

    // 요청 중 다시 눌러도 Chrome 권한 창을 두 번 띄우지 않는다.
    await model.activateYoutubeOverlay();
    answerPermissionRequest(true);
    await activation;

    expect(dependencies.youtubeOverlay.requestAndEnable).toHaveBeenCalledTimes(1);
    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: true, indicator: 'on', status: 'enabled' });
  });

  it('shows a denied row reason and keeps the popup usable when the user denies the permission', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: {
        requestAndEnable: vi.fn().mockResolvedValue(false),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.activateYoutubeOverlay();
    await model.updateOption('sourceUrl', 'https://www.youtube.com/watch?v=abc123_DEF0');

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      youtubeOverlay: {
        enabled: false,
        indicator: 'problem',
        message: '권한이 거부되어 표시하지 않아요. 권한을 다시 요청해 보세요.',
        status: 'denied',
      },
    });

    // 권한 다시 요청은 같은 켜기 동작이다.
    vi.mocked(dependencies.youtubeOverlay.requestAndEnable).mockResolvedValueOnce(true);
    await model.activateYoutubeOverlay();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ indicator: 'on', status: 'enabled' });
  });

  it('shows an error row when Chrome cannot request the permission', async () => {
    /** Popup download model. */
    const model = createPopupDownloadModel(
      createDependencies({
        youtubeOverlay: {
          requestAndEnable: vi.fn().mockRejectedValue(new Error('YouTube 권한을 요청하지 못했어요.')),
        },
      }),
    );

    await model.initialize();
    await model.activateYoutubeOverlay();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({
      enabled: false,
      indicator: 'problem',
      message: '썸네일 버튼을 켜지 못했어요. 다시 요청해 보세요.',
      status: 'error',
    });
  });

  it('shows an error row when the permission state cannot be read', async () => {
    /** Popup download model. */
    const model = createPopupDownloadModel(
      createDependencies({
        youtubeOverlay: {
          isEnabled: vi.fn().mockRejectedValue(new Error('YouTube 권한 상태를 확인하지 못했어요.')),
        },
      }),
    );

    await model.initialize();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({
      indicator: 'problem',
      message: '썸네일 버튼 권한을 확인하지 못했어요.',
      status: 'error',
    });
  });

  it('turns the setting off when the switch is turned off', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: {
        isEnabled: vi.fn().mockResolvedValue(true),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: true, indicator: 'on', status: 'enabled' });

    await model.deactivateYoutubeOverlay();

    expect(dependencies.youtubeOverlay.disable).toHaveBeenCalledTimes(1);
    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'disabled' });
  });

  it('keeps the switch on with a reason line when the setting cannot be saved on turning off', async () => {
    /** Popup download model. 설정이 그대로 켜져 있다. */
    const model = createPopupDownloadModel(
      createDependencies({
        youtubeOverlay: {
          disable: vi.fn().mockRejectedValue(new Error('썸네일 버튼을 끄지 못했어요.')),
          isEnabled: vi.fn().mockResolvedValue(true),
        },
      }),
    );

    await model.initialize();
    await model.deactivateYoutubeOverlay();

    // 설정이 켜진 채라 자동 주입이 계속되므로 켜짐(초록 점)으로 두고, 끄지 못한 이유만 알린다.
    expect(model.getSnapshot().youtubeOverlay).toMatchObject({
      indicator: 'on',
      status: 'enabled',
      turnOffError: '썸네일 버튼을 끄지 못했어요. 다시 시도해 보세요.',
    });
  });

  it('shows off when saving the setting fails but the thumbnail button is actually off', async () => {
    /** 상태 확인. 처음엔 켜져 있고, 끄기 실패 뒤 다시 읽으면 꺼져 있다. */
    const isEnabled = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    /** Popup download model. */
    const model = createPopupDownloadModel(
      createDependencies({
        youtubeOverlay: {
          disable: vi.fn().mockRejectedValue(new Error('썸네일 버튼을 끄지 못했어요.')),
          isEnabled,
        },
      }),
    );

    await model.initialize();
    await model.deactivateYoutubeOverlay();

    expect(model.getSnapshot().youtubeOverlay).toMatchObject({ indicator: 'off', status: 'disabled', turnOffError: null });
  });

  describe('with the real overlay adapter on fake Chrome storage and permissions', () => {
    it('keeps the YouTube permission when the switch is turned off, and shows the button off after reopening', async () => {
      /** 권한과 설정을 모두 켜 둔 Chrome. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: true, storedSetting: true });
      /** Popup model dependency. */
      const dependencies = createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.deactivateYoutubeOverlay();

      expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'disabled' });
      expect(chromeApi.permissions.remove).not.toHaveBeenCalled();
      expect(chromeApi.__isPermissionGranted()).toBe(true);

      // 권한이 남아 있어도 다시 연 Popup은 꺼진 상태로 보인다.
      /** 다시 연 Popup. */
      const reopened = createPopupDownloadModel(createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) }));

      await reopened.initialize();

      expect(reopened.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'disabled' });
    });

    it('shows the settings switch and header dot off when the permission is revoked outside the popup', async () => {
      /** 켜 둔 Chrome. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: true, storedSetting: true });

      chromeApi.__revokePermission();

      /** Popup download model. */
      const model = createPopupDownloadModel(createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) }));

      await model.initialize();

      expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: false, indicator: 'off', status: 'disabled' });
    });

    it('keeps the thumbnail button on after an update for a user who had turned it on', async () => {
      /** 업데이트 전 설치. 권한만 있고 설정값은 없다. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: true });
      /** Popup download model. */
      const model = createPopupDownloadModel(createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) }));

      await model.initialize();

      expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: true, indicator: 'on', status: 'enabled' });
    });

    it('turns the button on from the switch by requesting the permission when it is missing', async () => {
      /** 권한이 없는 Chrome. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: false });
      /** Popup download model. */
      const model = createPopupDownloadModel(createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) }));

      await model.initialize();
      await model.activateYoutubeOverlay();

      expect(chromeApi.permissions.request).toHaveBeenCalledTimes(1);
      expect(model.getSnapshot().youtubeOverlay).toMatchObject({ enabled: true, indicator: 'on', status: 'enabled' });
    });
  });

  it('tells the completed file retention days from the latest job, defaulting to 7 days', async () => {
    /** 최근 job이 없는 Popup. */
    const emptyModel = createPopupDownloadModel(createDependencies());

    await emptyModel.initialize();

    expect(emptyModel.getSnapshot().retentionDays).toBe(7);

    /** 최근 job이 있는 Popup. */
    const model = createPopupDownloadModel(
      createDependencies({
        downloadJobs: {
          getJobs: vi.fn().mockResolvedValue([
            createCompletedJob({ createdAt: '2026-06-24T05:00:00.000Z', jobId: 'job-old', retentionDays: 7 }),
            createCompletedJob({ createdAt: '2026-06-25T05:00:00.000Z', jobId: 'job-new', retentionDays: 3 }),
          ]),
        },
      }),
    );

    await model.initialize();

    expect(model.getSnapshot().retentionDays).toBe(3);
  });
});

describe('popup stage progress and problems', () => {
  it('moves the stage through checking, queued, processing and done, then back to idle', async () => {
    vi.useFakeTimers();

    try {
      /** 늦게 응답하는 job 제출. */
      const deferred = createDeferredSubmit();
      const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob: deferred.submitJob } });

      await model.initialize();

      expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle' });

      /** 진행 중인 제출. */
      const submit = model.submitDownload();

      expect(model.getSnapshot()).toMatchObject({
        canDownload: false,
        stagePhase: 'checking',
        status: { message: '서버 확인 중' },
      });

      deferred.resolve(createJob({ status: 'queued' }));
      await submit;

      expect(model.getSnapshot()).toMatchObject({
        canDownload: false,
        stagePhase: 'queued',
        status: { message: '대기 중' },
      });

      pushJobs([createJob({ status: 'processing' })]);

      expect(model.getSnapshot()).toMatchObject({
        canDownload: false,
        stagePhase: 'processing',
        status: { message: '받는 중' },
      });

      pushJobs([createCompletedJob()]);

      expect(model.getSnapshot()).toMatchObject({
        canDownload: true,
        stagePhase: 'done',
        status: { message: '다운로드를 시작했어요' },
      });

      vi.advanceTimersByTime(1799);
      expect(model.getSnapshot().stagePhase).toBe('done');

      vi.advanceTimersByTime(1);
      expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle' });
      // 완료 표시가 끝나도 job 자체는 완료 상태로 남는다.
      expect(model.getSnapshot().jobs[0]?.status).toBe('completed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a rejected submission as failed with the server reason and retries with the same input', async () => {
    /** 첫 제출은 서버가 거부하고 재시도는 접수된다. */
    const submitJob = vi
      .fn()
      .mockRejectedValueOnce(new DownloadJobSubmitError('rejected', '지원하지 않는 영상이에요.'))
      .mockResolvedValueOnce(createJob({ status: 'queued' }));
    const { model } = createStageModel({ downloadJobs: { submitJob } });

    await model.initialize();
    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '720');
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stagePhase: 'failed',
      status: { message: '지원하지 않는 영상이에요.' },
    });

    await model.submitDownload();

    expect(submitJob).toHaveBeenCalledTimes(2);
    expect(submitJob.mock.calls[1]).toEqual(submitJob.mock.calls[0]);
    expect(submitJob.mock.calls[1]?.[0]).toMatchObject({
      mode: 'video',
      quality: '720',
      sourceUrl: STAGE_VIDEO_URL,
    });
    expect(model.getSnapshot().stagePhase).toBe('queued');
  });

  it('separates an unreachable server from a failed request', async () => {
    /** 서버 연결 실패로 끝나는 job 제출. */
    const submitJob = vi
      .fn()
      .mockRejectedValue(new DownloadJobSubmitError('unreachable', '서버에 연결할 수 없어요.'));
    const { model } = createStageModel({ downloadJobs: { submitJob } });

    await model.initialize();
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stagePhase: 'unreachable',
      status: { kind: 'server-unreachable', message: '서버에 연결할 수 없어요. 서버 상태를 확인하고 다시 시도하세요.' },
    });

    await model.submitDownload();

    expect(submitJob).toHaveBeenCalledTimes(2);
    expect(submitJob.mock.calls[1]).toEqual(submitJob.mock.calls[0]);
  });

  it('shows a job that fails after acceptance as failed and retries with that job conditions', async () => {
    /** 첫 제출은 대기 job, 재시도도 대기 job으로 접수된다. */
    const submitJob = vi.fn().mockResolvedValue(createJob({ status: 'queued' }));
    const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob } });

    await model.initialize();
    await model.submitDownload();
    pushJobs([createJob({ message: '로그인이 필요한 영상입니다.', status: 'failed' })]);

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stagePhase: 'failed',
      status: { kind: 'download-failed', message: '로그인이 필요한 영상입니다.' },
    });

    await model.submitDownload();

    expect(submitJob).toHaveBeenCalledTimes(2);
    expect(submitJob.mock.calls[1]?.[0]).toMatchObject({
      mode: 'audio',
      quality: '192',
      sourceUrl: STAGE_VIDEO_URL,
    });
  });

  it('keeps retry available on the stage for a failure that may succeed next time', async () => {
    const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })) } });

    await model.initialize();
    await model.submitDownload();
    pushJobs([createJob({ errorCode: 'EXTRACTION_FAILED', message: '추출하지 못했어요.', status: 'failed' })]);

    expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'failed', stageRetryable: true });
  });

  it('keeps retry available after the server could not be reached', async () => {
    const { model } = createStageModel({
      downloadJobs: { submitJob: vi.fn().mockRejectedValue(new DownloadJobSubmitError('unreachable', '서버에 연결할 수 없어요.')) },
    });

    await model.initialize();
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'unreachable', stageRetryable: true });
  });

  it.each(['VIDEO_TOO_LARGE', 'YOUTUBE_AUTH_REQUIRED', 'YOUTUBE_FORMAT_UNAVAILABLE', 'INVALID_URL'] as const)(
    'locks the extract button on a %s failure and keeps the reason until the format or quality changes',
    async (errorCode) => {
      const submitJob = vi.fn().mockResolvedValue(createJob({ status: 'queued' }));
      const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob } });

      await model.initialize();
      await model.submitDownload();
      pushJobs([createJob({ displayStatus: 'failed', errorCode, message: '이유 한 줄', status: 'failed' })]);

      expect(model.getSnapshot()).toMatchObject({
        canDownload: false,
        stagePhase: 'failed',
        stageRetryable: false,
        status: { kind: 'download-failed', message: '이유 한 줄' },
      });

      // 같은 조건의 요청은 막고, 파일명만 고쳐서는 풀리지 않는다.
      await model.submitDownload();
      await model.updateOption('filename', '다른 이름');

      expect(submitJob).toHaveBeenCalledTimes(1);
      expect(model.getSnapshot()).toMatchObject({ canDownload: false, stagePhase: 'failed' });

      await model.updateOption('bitrate', '128');

      expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle', stageRetryable: true });

      await model.submitDownload();

      expect(submitJob).toHaveBeenCalledTimes(2);
      expect(submitJob.mock.calls[1]?.[0]).toMatchObject({ quality: '128' });
    },
  );

  it('shows the reason but leaves the request open when the quality was already changed in the search view while processing', async () => {
    /** job 제출 함수. */
    const submitJob = vi.fn().mockResolvedValue(createJob({ status: 'processing' }));
    /** Popup model과 job 변경 알림 함수. */
    const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob } });

    await model.initialize();
    await model.submitDownload();
    model.openView('search');
    await model.updateOption('bitrate', '128');
    model.openView('main');
    pushJobs([createJob({ displayStatus: 'failed', errorCode: 'VIDEO_TOO_LARGE', message: '이유 한 줄', status: 'failed' })]);

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      stagePhase: 'failed',
      stageRetryable: false,
      status: { message: '이유 한 줄' },
    });

    await model.submitDownload();

    expect(submitJob).toHaveBeenCalledTimes(2);
    expect(submitJob.mock.calls[1]?.[0]).toMatchObject({ mode: 'audio', quality: '128' });
  });

  it('locks the extract button again when the quality is changed and then put back to the one that would fail again', async () => {
    /** job 제출 함수. */
    const submitJob = vi.fn().mockResolvedValue(createJob({ status: 'queued' }));
    /** Popup model과 job 변경 알림 함수. */
    const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob } });

    await model.initialize();
    await model.submitDownload();
    pushJobs([createJob({ displayStatus: 'failed', errorCode: 'VIDEO_TOO_LARGE', status: 'failed' })]);
    await model.updateOption('bitrate', '128');
    await model.updateOption('bitrate', '192');

    expect(model.getSnapshot().canDownload).toBe(false);

    await model.submitDownload();

    expect(submitJob).toHaveBeenCalledTimes(1);
  });

  it('unlocks a too-large failure when the format is changed', async () => {
    const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })) } });

    await model.initialize();
    await model.submitDownload();
    pushJobs([createJob({ errorCode: 'VIDEO_TOO_LARGE', status: 'failed' })]);
    await model.updateOption('mode', 'video');

    expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle' });
  });

  it('clears a failure once the user changes the request conditions', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        submitJob: vi.fn().mockRejectedValue(new DownloadJobSubmitError('rejected', '거부됨')),
      },
    });

    await model.initialize();
    await model.submitDownload();
    await model.updateOption('bitrate', '320');

    expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle' });
  });

  it('lets a newer job of the stage video replace an earlier submit failure', async () => {
    const { model, pushJobs } = createStageModel({
      downloadJobs: {
        submitJob: vi.fn().mockRejectedValue(new DownloadJobSubmitError('rejected', '거부됨')),
      },
    });

    await model.initialize();
    await model.submitDownload();

    expect(model.getSnapshot().stagePhase).toBe('failed');

    // 썸네일 버튼 같은 다른 경로로 같은 영상의 새 job이 접수됐다.
    pushJobs([createJob({ jobId: 'job-overlay', status: 'processing' })]);

    expect(model.getSnapshot().stagePhase).toBe('processing');
  });

  it('ignores job progress of another video and keeps that video submittable', async () => {
    const { dependencies, model, pushJobs } = createStageModel();

    await model.initialize();
    pushJobs([createJob({ jobId: 'job-other', sourceUrl: OTHER_VIDEO_URL, status: 'processing' })]);

    expect(model.getSnapshot()).toMatchObject({
      canDownload: true,
      downloading: true,
      stagePhase: 'idle',
    });

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
  });

  it('locks submitting the stage video while its own job is still in progress', async () => {
    const { dependencies, model, pushJobs } = createStageModel();

    await model.initialize();
    pushJobs([createJob({ status: 'queued' })]);

    expect(model.getSnapshot()).toMatchObject({ canDownload: false, stagePhase: 'queued' });

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();
  });

  it('restores the in-progress phase of the stage video when the popup reopens', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createJob({ createdAt: '2026-06-24T05:33:00.000Z', jobId: 'job-other', sourceUrl: OTHER_VIDEO_URL, status: 'queued' }),
          createJob({ status: 'processing' }),
        ]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({
      canDownload: false,
      stagePhase: 'processing',
      status: { kind: 'job-processing', message: '받는 중' },
    });
  });

  it('starts idle on reopen when the stage video job had already finished before opening', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([createJob({ message: '실패', status: 'failed' })]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({ canDownload: true, stagePhase: 'idle' });
  });
});

describe('popup filename editing', () => {
  it('submits the edited filename sanitized with the extension of the chosen format', async () => {
    const { dependencies, model } = createStageModel();

    await model.initialize();
    await model.updateOption('mode', 'video');
    await model.updateOption('filename', '  ../공연/풀버전\r\n ');

    expect(model.getSnapshot()).toMatchObject({ fileExtension: 'mp4', stageFilename: '.. 공연 풀버전' });

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ localFilename: '.. 공연 풀버전.mp4', mode: 'video' }),
    );
  });

  it('falls back to the title-based default name when the edit is committed empty', async () => {
    const { dependencies, model } = createStageModel({
      tabs: { getCurrentTab: vi.fn().mockResolvedValue({ title: '서울/공연 풀버전 - YouTube', url: STAGE_VIDEO_URL }) },
    });

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({ fileExtension: 'mp3', stageFilename: '서울 공연 풀버전' });

    await model.updateOption('filename', '내 파일');
    await model.updateOption('filename', '   ');

    expect(model.getSnapshot().stageFilename).toBe('서울 공연 풀버전');

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ localFilename: '서울 공연 풀버전.mp3' }),
    );
  });

  it('uses the video ID as the default name when the stage title is unknown', async () => {
    const { dependencies, model } = createStageModel({
      tabs: { getCurrentTab: vi.fn().mockResolvedValue({ title: '예시 페이지', url: 'https://example.com/' }) },
    });

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://youtu.be/abc123_DEF0');

    expect(model.getSnapshot().stageFilename).toBe('abc123_DEF0');

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ localFilename: 'abc123_DEF0.mp3' }),
    );
  });

  it('uses the requested video title from the accepted job for a pasted video with no tab title', async () => {
    const { dependencies, model } = createStageModel({
      downloadJobs: {
        submitJob: vi.fn().mockResolvedValue(createJob({ title: '서울/공연 풀버전' })),
      },
      tabs: { getCurrentTab: vi.fn().mockResolvedValue({ title: '예시 페이지', url: 'https://example.com/' }) },
    });

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://youtu.be/abc123_DEF0');

    expect(model.getSnapshot()).toMatchObject({ stageFilename: 'abc123_DEF0', stageSource: { title: null } });

    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      stageFilename: '서울 공연 풀버전',
      stageSource: { kind: 'pasted', title: '서울/공연 풀버전' },
    });
  });

  it('keeps the edited filename when the accepted job brings the requested video title', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        submitJob: vi.fn().mockResolvedValue(createJob({ title: '서울 공연 풀버전' })),
      },
      tabs: { getCurrentTab: vi.fn().mockResolvedValue({ title: '예시 페이지', url: 'https://example.com/' }) },
    });

    await model.initialize();
    await model.updateOption('sourceUrl', 'https://youtu.be/abc123_DEF0');
    await model.updateOption('filename', '내 파일');
    await model.submitDownload();

    expect(model.getSnapshot()).toMatchObject({
      stageFilename: '내 파일',
      stageSource: { title: '서울 공연 풀버전' },
    });
  });

  it('prefers the tab title over the job title for the active tab video', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([createCompletedJob({ title: '서버 제목' })]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({ stageFilename: '무대 영상', stageSource: { title: '무대 영상' } });
  });

  it('never stores the filename while still storing format and quality', async () => {
    const { dependencies, model } = createStageModel();

    await model.initialize();
    await model.updateOption('filename', '내 파일');
    await model.updateOption('mode', 'video');

    expect(dependencies.storage.saveOptions).toHaveBeenCalledTimes(1);
    expect(dependencies.storage.saveOptions).toHaveBeenCalledWith(expect.objectContaining({ mode: 'video' }));
    expect(model.getSnapshot().stageFilename).toBe('내 파일');
  });

  it('ignores a filename stored by an earlier version', async () => {
    const { dependencies, model } = createStageModel({
      storage: { loadOptions: vi.fn().mockResolvedValue({ ...DEFAULT_DOWNLOAD_OPTIONS, filename: '예전 이름' }) },
    });

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({ options: { filename: '' }, stageFilename: '무대 영상' });

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ localFilename: '무대 영상.mp3' }),
    );
  });

  it('clears the edited filename when the stage video changes but keeps it for the same video', async () => {
    const { model } = createStageModel();

    await model.initialize();
    await model.updateOption('filename', '내 파일');
    // 같은 영상의 다른 주소 형식은 원본 영상이 바뀐 것이 아니다.
    await model.updateOption('sourceUrl', 'https://youtu.be/abc123_DEF0');

    expect(model.getSnapshot().stageFilename).toBe('내 파일');

    await model.updateOption('sourceUrl', OTHER_VIDEO_URL);

    expect(model.getSnapshot()).toMatchObject({ options: { filename: '' }, stageFilename: 'other_VID01' });

    await model.updateOption('sourceUrl', STAGE_VIDEO_URL);

    expect(model.getSnapshot().stageFilename).toBe('무대 영상');
  });

  it('does not change the filename while the stage video is in progress', async () => {
    const { model, pushJobs } = createStageModel();

    await model.initialize();
    pushJobs([createJob({ status: 'processing' })]);
    await model.updateOption('filename', '내 파일');

    expect(model.getSnapshot()).toMatchObject({ stageFilename: '무대 영상', stagePhase: 'processing' });
  });

  it('does not repeat the extension when the edited name already ends with it', async () => {
    const { dependencies, model } = createStageModel();

    await model.initialize();
    await model.updateOption('filename', '내 곡.MP3');

    expect(model.getSnapshot().stageFilename).toBe('내 곡');

    await model.submitDownload();

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ localFilename: '내 곡.mp3' }),
    );
  });
});

describe('popup recent requests', () => {
  /** 테스트 기준 현재 시각. job 생성 시각과 보관 기간으로 만료를 판정할 때 쓴다. */
  const NOW = new Date('2026-06-25T00:00:00.000Z');

  beforeEach(() => {
    // fixture job의 생성 시각과 보관 기간이 만료 판정에 쓰이므로 날짜만 고정한다.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives the badge and the single action of each recent request from the job state and expiry, leaving failed requests out', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createJob({ createdAt: '2026-06-24T05:36:00.000Z', jobId: 'job-queued', status: 'queued', title: '대기 영상' }),
          createJob({ createdAt: '2026-06-24T05:35:00.000Z', displayStatus: 'processing', jobId: 'job-processing', status: 'processing' }),
          createCompletedJob({ createdAt: '2026-06-24T05:34:00.000Z', jobId: 'job-completed', title: '완료 영상' }),
          createJob({ createdAt: '2026-06-24T05:33:00.000Z', displayStatus: 'failed', jobId: 'job-failed', message: '추출하지 못했어요.', status: 'failed' }),
          // 서버가 만료로 알려 준 job과, 저장 뒤 보관 기간이 지나 완료로 남아 있는 job 모두 만료다.
          createCompletedJob({ createdAt: '2026-06-24T05:32:00.000Z', displayStatus: 'expired', jobId: 'job-expired-server' }),
          createCompletedJob({ createdAt: '2026-06-10T05:32:00.000Z', jobId: 'job-expired-local', retentionDays: 7 }),
        ]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot().recentRequests.map(({ action, jobId, state, stateLabel }) => ({ action, jobId, state, stateLabel }))).toEqual([
      { action: null, jobId: 'job-queued', state: 'queued', stateLabel: '대기 중' },
      { action: null, jobId: 'job-processing', state: 'processing', stateLabel: '받는 중' },
      { action: 'redownload', jobId: 'job-completed', state: 'completed', stateLabel: '완료' },
      { action: 'rerequest', jobId: 'job-expired-server', state: 'expired', stateLabel: '만료됨' },
      { action: 'rerequest', jobId: 'job-expired-local', state: 'expired', stateLabel: '만료됨' },
    ]);
    expect(model.getSnapshot().recentRequests[0]).toMatchObject({
      mode: 'audio',
      quality: '192',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc123_DEF0/hqdefault.jpg',
      title: '대기 영상',
      videoId: 'abc123_DEF0',
    });
    // 제목을 모르는 job은 영상 ID를 제목 자리에 쓴다.
    expect(model.getSnapshot().recentRequests[1].title).toBe('abc123_DEF0');
    // 실패한 요청은 저장 목록에는 남지만 최근 요청에는 나오지 않는다.
    expect(model.getSnapshot().jobs.map((job) => job.jobId)).toContain('job-failed');
  });

  it('shows no recent requests at all when every stored job failed', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createJob({ displayStatus: 'failed', errorCode: 'EXTRACTION_FAILED', jobId: 'job-a', status: 'failed' }),
          createJob({ createdAt: '2026-06-24T05:31:00.000Z', displayStatus: 'failed', errorCode: 'VIDEO_TOO_LARGE', jobId: 'job-b', status: 'failed' }),
        ]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot().recentRequests).toEqual([]);
  });

  it.each([
    ['expired', createCompletedJob({ displayStatus: 'expired', jobId: 'job-old', quality: '720', sourceUrl: OTHER_VIDEO_URL, title: '다른 영상/라이브', type: 'video' })],
  ])('resubmits a %s request with the source, format and quality of its job and the default filename', async (_state, job) => {
    /** 재제출로 새로 생긴 job. */
    const newJob = createJob({ createdAt: '2026-06-24T06:00:00.000Z', jobId: 'job-new', quality: '720', sourceUrl: OTHER_VIDEO_URL, type: 'video' });
    const { dependencies, model } = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([job]), submitJob: vi.fn().mockResolvedValue(newJob) },
      // 무대의 형식·품질과 다른 조건이어도 job의 조건으로 보낸다.
      storage: { loadOptions: vi.fn().mockResolvedValue({ ...DEFAULT_DOWNLOAD_OPTIONS, bitrate: '320', mode: 'audio' }) },
    });

    await model.initialize();
    await model.updateOption('filename', '무대에서 고친 이름');
    await model.runRecentRequestAction('job-old');

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith({
      apiBaseUrl: DEFAULT_DOWNLOAD_OPTIONS.apiBaseUrl,
      localFilename: '다른 영상 라이브.mp4',
      mode: 'video',
      quality: '720',
      sourceUrl: OTHER_VIDEO_URL,
    });
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
    expect(model.getSnapshot().recentRequests.map((request) => request.jobId)).toEqual(['job-new', 'job-old']);
    // 다른 영상의 재제출은 무대를 바꾸지 않는다.
    expect(model.getSnapshot()).toMatchObject({ stagePhase: 'idle', stageFilename: '무대에서 고친 이름' });
  });

  it('restarts the local download from the job download address for a completed request', async () => {
    const { dependencies, model } = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createCompletedJob({ title: '완료 영상', type: 'audio' })]) },
    });

    await model.initialize();
    await model.runRecentRequestAction('job-1');

    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      'https://mytube-extract-api.codeliners.cc/downloads/job-1/file',
      '완료 영상.mp3',
    );
    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();
  });

  it('offers a new request instead of a download for a completed request past its retention', async () => {
    const { dependencies, model } = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createCompletedJob({ createdAt: '2026-06-01T00:00:00.000Z', retentionDays: 7 })]) },
    });

    await model.initialize();

    expect(model.getSnapshot().recentRequests[0]).toMatchObject({ action: 'rerequest', state: 'expired' });

    await model.runRecentRequestAction('job-1');

    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'audio', quality: '192', sourceUrl: STAGE_VIDEO_URL }),
    );
  });

  it('does nothing for a request that is still in progress', async () => {
    const { dependencies, model } = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createJob({ jobId: 'job-queued' })]) },
    });

    await model.initialize();
    await model.runRecentRequestAction('job-queued');

    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
  });

  it('shows why a recent request action failed and blocks repeated presses while it runs', async () => {
    /** 응답을 직접 정하는 제출. */
    const deferred = createDeferredSubmit();
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([createCompletedJob({ displayStatus: 'expired' })]),
        submitJob: deferred.submitJob,
      },
    });

    await model.initialize();

    /** 진행 중인 다시 요청. */
    const running = model.runRecentRequestAction('job-1');

    expect(model.getSnapshot().recentRequests[0].pending).toBe(true);
    await model.runRecentRequestAction('job-1');
    expect(deferred.submitJob).toHaveBeenCalledTimes(1);

    deferred.resolve(createJob({ jobId: 'job-2', createdAt: '2026-06-24T06:00:00.000Z' }));
    await running;

    expect(model.getSnapshot()).toMatchObject({ recentActionResult: { kind: 'started', message: '다시 요청했어요' } });
    expect(model.getSnapshot().recentRequests.every((request) => !request.pending)).toBe(true);

    // 다시 다운로드 실패는 그 이유를 recent 화면에 남긴다.
    const failingModel = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createCompletedJob()]) },
      downloads: { startDownload: vi.fn().mockRejectedValue(new Error('다운로드를 시작하지 못했어요.')) },
    }).model;

    await failingModel.initialize();
    await failingModel.runRecentRequestAction('job-1');

    expect(failingModel.getSnapshot().recentActionResult).toEqual({ kind: 'failed', message: '다운로드를 시작하지 못했어요.' });

    failingModel.openView('main');

    expect(failingModel.getSnapshot().recentActionResult).toBeNull();
  });

  it('builds display info without errors for an old job with no source and for an empty list', async () => {
    const { model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createCompletedJob({ displayStatus: 'expired', jobId: 'job-old-expired', sourceUrl: null, type: 'video' }),
          createCompletedJob({ jobId: 'job-old-completed', sourceUrl: null }),
        ]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot().recentRequests).toMatchObject([
      // 다시 보낼 원본이 없으면 다시 요청할 수 없다. 썸네일 대신 형식으로 그린다.
      { action: null, jobId: 'job-old-expired', mode: 'video', state: 'expired', thumbnailUrl: null, title: '비디오 MP4', videoId: null },
      // 완료 파일 주소는 남아 있어 다시 내려받을 수 있다.
      { action: 'redownload', jobId: 'job-old-completed', mode: 'audio', state: 'completed', thumbnailUrl: null, title: '오디오 MP3', videoId: null },
    ]);

    const emptyModel = createStageModel().model;

    await emptyModel.initialize();

    expect(emptyModel.getSnapshot()).toMatchObject({ recentRequests: [], view: 'main' });
  });

  it('opens the recent view inside the popup, returns to the stage, and always starts on the stage', async () => {
    const { model } = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createCompletedJob()]) },
    });

    expect(model.getSnapshot().view).toBe('main');

    await model.initialize();
    model.openView('recent');

    expect(model.getSnapshot().view).toBe('recent');

    model.openView('main');

    expect(model.getSnapshot().view).toBe('main');

    // 다시 연 Popup은 새 model이라 무대에서 시작한다.
    model.openView('recent');
    const reopened = createStageModel({
      downloadJobs: { getJobs: vi.fn().mockResolvedValue([createCompletedJob()]) },
    }).model;

    await reopened.initialize();

    expect(reopened.getSnapshot().view).toBe('main');
  });

  it('locks resubmitting a request while another request for the same video is in progress', async () => {
    const { dependencies, model } = createStageModel({
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue([
          createJob({ createdAt: '2026-06-24T06:00:00.000Z', jobId: 'job-new', status: 'processing', displayStatus: 'processing' }),
          createCompletedJob({ displayStatus: 'expired', jobId: 'job-old' }),
        ]),
      },
    });

    await model.initialize();

    expect(model.getSnapshot().recentRequests[1]).toMatchObject({ action: 'rerequest', locked: true });

    await model.runRecentRequestAction('job-old');

    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();
  });
});

/** 테스트용 검색 결과 영상을 만든다. */
function createSearchVideo(overrides: Partial<YoutubeSearchVideo> = {}): YoutubeSearchVideo {
  return {
    channelName: '셰프 채널',
    duration: '4:07',
    publishedTime: '3년 전',
    title: '토마토 파스타',
    videoId: 'pastaVID001',
    viewCount: '59만회',
    ...overrides,
  };
}

describe('popup search', () => {
  it('opens the search view from the stage with nothing searched yet and goes back to the same stage', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: '탭 영상 - YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');

    expect(model.getSnapshot()).toMatchObject({ search: { query: '', state: { kind: 'idle' } }, view: 'search' });

    model.openView('main');

    expect(model.getSnapshot()).toMatchObject({ stageSource: { videoId: 'abc123_DEF0' }, view: 'main' });
  });

  it('shows the search as loading until the results arrive', async () => {
    /** 검색 응답을 끝내는 함수. */
    let resolveSearch: (result: YoutubeSearchResult) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: {
        search: vi.fn(
          () =>
            new Promise<YoutubeSearchResult>((resolve) => {
              resolveSearch = resolve;
            }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');

    /** 진행 중인 검색. */
    const searching = model.submitSearch('  토마토 파스타  ');

    await vi.waitFor(() =>
      expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: { kind: 'loading' } }),
    );
    expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('토마토 파스타');

    resolveSearch({ kind: 'results', videos: [createSearchVideo()] });
    await searching;

    expect(model.getSnapshot().search).toEqual({
      query: '토마토 파스타',
      state: { kind: 'results', videos: [createSearchVideo()] },
    });
    // 이미 허용한 사용자에게 권한을 다시 묻지 않는다.
    expect(dependencies.youtubeOverlay.requestPermission).not.toHaveBeenCalled();
  });

  it.each(['', '   '])('does not search for a blank query (%j) and keeps the results on screen', async (blankQuery) => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: { search: vi.fn().mockResolvedValue({ kind: 'results', videos: [createSearchVideo()] }) },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.submitSearch('토마토 파스타');
    await model.submitSearch(blankQuery);

    expect(dependencies.youtubeSearch.search).toHaveBeenCalledTimes(1);
    expect(model.getSnapshot().search).toMatchObject({ query: '토마토 파스타', state: { kind: 'results' } });
  });

  it('drops a late response of the previous search', async () => {
    /** 검색어별 응답을 끝내는 함수. */
    const resolvers = new Map<string, (result: YoutubeSearchResult) => void>();
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: {
        search: vi.fn(
          (query: string) =>
            new Promise<YoutubeSearchResult>((resolve) => {
              resolvers.set(query, resolve);
            }),
        ),
      },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);
    /** 나중 검색의 결과. */
    const latestVideo = createSearchVideo({ title: '김치찌개', videoId: 'kimchiVID01' });

    await model.initialize();

    /** 먼저 보낸 검색. */
    const firstSearch = model.submitSearch('토마토 파스타');

    await vi.waitFor(() => expect(resolvers.has('토마토 파스타')).toBe(true));

    /** 이어서 보낸 검색. */
    const secondSearch = model.submitSearch('김치찌개');

    await vi.waitFor(() => expect(resolvers.has('김치찌개')).toBe(true));

    // 이전 검색이 먼저 끝나도 새 검색의 로딩을 덮지 않는다.
    resolvers.get('토마토 파스타')?.({ kind: 'results', videos: [createSearchVideo()] });
    await firstSearch;
    expect(model.getSnapshot().search).toEqual({ query: '김치찌개', state: { kind: 'loading' } });

    resolvers.get('김치찌개')?.({ kind: 'results', videos: [latestVideo] });
    await secondSearch;
    expect(model.getSnapshot().search).toEqual({ query: '김치찌개', state: { kind: 'results', videos: [latestVideo] } });
  });

  it.each(['empty', 'network-failed', 'page-unreadable'] as const)('keeps the %s outcome apart from the others', async (kind) => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: { search: vi.fn().mockResolvedValue({ kind }) },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    await model.submitSearch('토마토 파스타');

    expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: { kind } });
  });

  it('shares the stored format and quality with the stage', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies();
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');
    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '1080');
    model.openView('main');

    expect(model.getSnapshot()).toMatchObject({ fileExtension: 'mp4', options: { mode: 'video', resolution: '1080' } });
    expect(dependencies.storage.saveOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'video', resolution: '1080' }),
    );
  });

  it('tells that the format could not be stored even when nothing is on the stage', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      storage: { saveOptions: vi.fn().mockRejectedValueOnce(new Error('저장 실패')).mockResolvedValue(undefined) },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');
    await model.updateOption('mode', 'video');
    expect(model.getSnapshot().optionsSaveFailed).toBe(true);

    await model.updateOption('mode', 'audio');
    expect(model.getSnapshot().optionsSaveFailed).toBe(false);
  });

  describe('YouTube access', () => {
    it('explains the access first and asks Chrome only when the user agrees, then searches the same query', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeSearch: { search: vi.fn().mockResolvedValue({ kind: 'results', videos: [createSearchVideo()] }) },
      });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');

      expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: { kind: 'permission' } });
      expect(dependencies.youtubeOverlay.requestPermission).not.toHaveBeenCalled();
      expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();

      await model.allowSearchAccess('토마토 파스타');

      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('토마토 파스타');
      expect(model.getSnapshot().search).toMatchObject({ query: '토마토 파스타', state: { kind: 'results' } });
    });

    it.each([
      ['the user refuses', () => Promise.resolve(false)],
      ['Chrome cannot show the request', () => Promise.reject(new Error('권한을 요청하지 못했어요.'))],
    ])('stays on the explanation when %s, so the user can allow it later', async (_situation, firstAnswer) => {
      /** 처음에는 허용되지 않고 다음에는 허용되는 권한 요청. */
      const requestPermission = vi.fn<() => Promise<boolean>>().mockImplementationOnce(firstAnswer).mockResolvedValue(true);
      /** Popup model dependency. */
      const dependencies = createDependencies({ youtubeOverlay: { requestPermission } });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess('토마토 파스타');

      expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: { kind: 'permission' } });
      expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();

      await model.allowSearchAccess('토마토 파스타');

      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('토마토 파스타');
    });

    it('keeps pasting an address and requesting from the stage after the user refuses the access', async () => {
      /** 권한 요청을 거부하는 Popup model dependency. */
      const dependencies = createDependencies({ youtubeOverlay: { requestPermission: vi.fn().mockResolvedValue(false) } });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess('토마토 파스타');

      expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: { kind: 'permission' } });

      await model.submitSearch('https://youtu.be/abc123_DEF0');

      expect(model.getSnapshot()).toMatchObject({ canDownload: true, stageSource: { videoId: 'abc123_DEF0' }, view: 'main' });

      await model.submitDownload();

      expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
      expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();
    });

    it('asks Chrome once while the answer is pending and then searches the latest query', async () => {
      /** 권한 창에 답하는 함수. */
      let answer: (granted: boolean) => void = () => {};
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: {
          requestPermission: vi.fn(
            () =>
              new Promise<boolean>((resolve) => {
                answer = resolve;
              }),
          ),
        },
      });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');

      /** 답을 기다리는 권한 요청. */
      const allowing = model.allowSearchAccess('토마토 파스타');

      await model.allowSearchAccess('토마토 파스타');
      await model.submitSearch('김치찌개');
      answer(true);
      await allowing;

      expect(dependencies.youtubeOverlay.requestPermission).toHaveBeenCalledTimes(1);
      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('김치찌개');
    });

    it('searches the query the user corrected on the explanation without pressing Enter', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies();
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess(' 김치찌개 ');

      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('김치찌개');
      expect(model.getSnapshot().search.query).toBe('김치찌개');
    });

    it('puts a video address entered on the explanation on the stage without asking Chrome or searching', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies();
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess(' https://youtu.be/abc123_DEF0 ');

      expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();
      expect(dependencies.youtubeOverlay.requestPermission).not.toHaveBeenCalled();
      expect(model.getSnapshot()).toMatchObject({
        options: { sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0' },
        stageSource: { videoId: 'abc123_DEF0' },
        view: 'main',
      });
    });

    it('keeps the explained query when the search box is empty on allowing', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies();
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess('  ');

      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('토마토 파스타');
    });

    it('does not lose a query submitted right before the access is allowed', async () => {
      /** 권한 창에 답하는 함수. */
      let answer: (granted: boolean) => void = () => {};
      /** 두 번째 검색의 권한 읽기를 끝내는 함수. */
      let finishPermissionRead: (granted: boolean) => void = () => {};
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: {
          hasPermission: vi
            .fn<() => Promise<boolean>>()
            .mockResolvedValueOnce(false)
            .mockImplementation(
              () =>
                new Promise((resolve) => {
                  finishPermissionRead = resolve;
                }),
            ),
          requestPermission: vi.fn(
            () =>
              new Promise<boolean>((resolve) => {
                answer = resolve;
              }),
          ),
        },
      });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');

      /** 답을 기다리는 권한 요청. */
      const allowing = model.allowSearchAccess('토마토 파스타');
      /** 권한을 읽는 중인 새 검색. */
      const submitting = model.submitSearch('김치찌개');

      answer(true);
      await allowing;
      finishPermissionRead(true);
      await submitting;

      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('김치찌개');
      expect(model.getSnapshot().search.query).toBe('김치찌개');
    });

    it('explains the access when the permission cannot be read', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: { hasPermission: vi.fn().mockRejectedValue(new Error('권한 상태를 확인하지 못했어요.')) },
      });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');

      expect(model.getSnapshot().search.state).toEqual({ kind: 'permission' });
    });

    it('does not turn the thumbnail button on when only the search access is allowed', async () => {
      /** 권한이 없는 기존 설치의 Chrome API. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: false });
      /** Popup model dependency. */
      const dependencies = createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');
      await model.allowSearchAccess('토마토 파스타');

      expect(chromeApi.__isPermissionGranted()).toBe(true);
      expect(dependencies.youtubeSearch.search).toHaveBeenCalledTimes(1);
      expect(model.getSnapshot().youtubeOverlay.status).toBe('disabled');

      /** 검색 권한만 허용한 뒤 다시 연 Popup. */
      const reopenedModel = createPopupDownloadModel(
        createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) }),
      );

      await reopenedModel.initialize();

      expect(reopenedModel.getSnapshot().youtubeOverlay.status).toBe('disabled');
    });

    it('searches without asking again for a user who already uses the thumbnail button', async () => {
      /** 썸네일 버튼을 켜 둔 기존 설치의 Chrome API. */
      const chromeApi = createFakeOverlayChrome({ permissionGranted: true, storedSetting: true });
      /** Popup model dependency. */
      const dependencies = createDependencies({ youtubeOverlay: createYoutubeOverlayAdapter(chromeApi) });
      /** Popup download model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      await model.submitSearch('토마토 파스타');

      expect(chromeApi.permissions.request).not.toHaveBeenCalled();
      expect(dependencies.youtubeSearch.search).toHaveBeenCalledTimes(1);
    });
  });
});

describe('popup search requests', () => {
  /** 테스트용 검색 결과 영상 둘. */
  const videos = [
    createSearchVideo({ title: '토마토 파스타', videoId: 'pastaVID001' }),
    createSearchVideo({ title: '크림 리조또', videoId: 'risottoVID2' }),
  ];

  /** 검색을 끝낸 model과 dependency를 만든다. 저장 목록 구독자를 잡아 두어 job 변화를 흉내 낼 수 있다. */
  async function openResults(overrides: PopupDownloadModelDependencyOverrides = {}, initialJobs: DownloadJob[] = []) {
    /** Background가 알리는 job 목록 구독자. */
    let publishJobs: (jobs: DownloadJob[]) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      ...overrides,
      downloadJobs: {
        getJobs: vi.fn().mockResolvedValue(initialJobs),
        subscribeJobs: vi.fn((listener: (jobs: DownloadJob[]) => void) => {
          publishJobs = listener;
          return () => {};
        }),
        submitJob: vi.fn((input: { sourceUrl: string }) =>
          Promise.resolve(createJob({ jobId: `job-${input.sourceUrl.slice(-11)}`, sourceUrl: input.sourceUrl })),
        ),
        ...overrides.downloadJobs,
      },
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true), ...overrides.youtubeOverlay },
      youtubeSearch: { search: vi.fn().mockResolvedValue({ kind: 'results', videos }), ...overrides.youtubeSearch },
    });
    /** Popup download model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');
    await model.submitSearch('파스타');

    return { dependencies, model, publishJobs: (jobs: DownloadJob[]) => publishJobs(jobs) };
  }

  /** 결과 한 줄의 요청 상태. */
  function requestOf(model: ReturnType<typeof createPopupDownloadModel>, videoId: string) {
    return model.getSnapshot().searchRequests[videoId];
  }

  it('requests the chosen format and quality with a title-based filename through the background submit path', async () => {
    const { dependencies, model } = await openResults();

    await model.updateOption('mode', 'video');
    await model.updateOption('resolution', '1080');
    await model.requestSearchResult('pastaVID001');

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith({
      apiBaseUrl: DEFAULT_DOWNLOAD_OPTIONS.apiBaseUrl,
      localFilename: '토마토 파스타.mp4',
      mode: 'video',
      quality: '1080',
      sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001',
    });
  });

  it('lets several results be requested one after another and hides the button only of the ones in progress', async () => {
    const { dependencies, model } = await openResults();

    await model.requestSearchResult('pastaVID001');
    await model.requestSearchResult('risottoVID2');

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(2);
    expect(requestOf(model, 'pastaVID001')).toMatchObject({ kind: 'busy' });
    expect(requestOf(model, 'risottoVID2')).toMatchObject({ kind: 'busy' });
  });

  it('hides the button while the request is being submitted and refuses a second press', async () => {
    /** 제출 응답을 끝내는 함수. */
    let finishSubmit: (job: DownloadJob) => void = () => {};
    const { dependencies, model } = await openResults({
      downloadJobs: {
        submitJob: vi.fn(
          () =>
            new Promise<DownloadJob>((resolve) => {
              finishSubmit = resolve;
            }),
        ),
      },
    });
    /** 첫 제출. */
    const first = model.requestSearchResult('pastaVID001');

    expect(requestOf(model, 'pastaVID001')).toMatchObject({ kind: 'busy' });
    expect(requestOf(model, 'risottoVID2')).toEqual({ kind: 'idle' });

    await model.requestSearchResult('pastaVID001');
    finishSubmit(createJob({ sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' }));
    await first;

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
  });

  it('follows the latest request of the same video: busy while in progress, then done with the button back', async () => {
    const { model, publishJobs } = await openResults();

    await model.requestSearchResult('pastaVID001');
    publishJobs([createJob({ displayStatus: 'processing', jobId: 'job-pastaVID001', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', status: 'processing' })]);

    expect(requestOf(model, 'pastaVID001')).toMatchObject({ kind: 'busy' });

    publishJobs([createCompletedJob({ createdAt: new Date().toISOString(), jobId: 'job-pastaVID001', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' })]);

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'done' });
  });

  it('gives a busy result the progress border of its latest job: running while sending and waiting, filled with the real value, running again while wrapping up', async () => {
    /** 제출 응답을 끝내는 함수. */
    let finishSubmit: (job: DownloadJob) => void = () => {};
    const { model, publishJobs } = await openResults({
      downloadJobs: {
        submitJob: vi.fn(
          () =>
            new Promise<DownloadJob>((resolve) => {
              finishSubmit = resolve;
            }),
        ),
      },
    });
    /** 요청한 영상의 job 하나를 지정한 상태로 만든다. */
    const pastaJob = (overrides: Partial<DownloadJob>) =>
      createJob({ jobId: 'job-pastaVID001', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', ...overrides });
    /** 요청 중이다. */
    const pending = model.requestSearchResult('pastaVID001');

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'busy', progress: { border: { kind: 'running' }, label: '서버 확인 중' } });

    finishSubmit(pastaJob({ status: 'queued' }));
    await pending;

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'busy', progress: { border: { kind: 'running' }, label: '대기 중' } });

    publishJobs([pastaJob({ displayStatus: 'processing', progress: null, status: 'processing' })]);
    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'busy', progress: { border: { kind: 'running' }, label: '대기 중' } });

    publishJobs([pastaJob({ displayStatus: 'processing', progress: 42, status: 'processing' })]);
    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'busy', progress: { border: { kind: 'filled', percent: 42 }, label: '받는 중' } });

    publishJobs([pastaJob({ displayStatus: 'processing', progress: 100, status: 'processing' })]);
    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'busy', progress: { border: { kind: 'running' }, label: '마무리 중' } });

    // 끝나면 테두리 없이 `완료`만 남는다. 다른 결과의 상태는 그대로다.
    publishJobs([createCompletedJob({ createdAt: new Date().toISOString(), jobId: 'job-pastaVID001', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' })]);
    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'done' });
    expect(requestOf(model, 'risottoVID2')).toEqual({ kind: 'idle' });
  });

  it('shows a request that was already running when the popup opened, and treats an expired one as not requested', async () => {
    const { model } = await openResults({}, [
      createJob({ displayStatus: 'processing', jobId: 'job-a', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', status: 'processing' }),
      createCompletedJob({ displayStatus: 'expired', jobId: 'job-b', sourceUrl: 'https://www.youtube.com/watch?v=risottoVID2' }),
    ]);

    expect(requestOf(model, 'pastaVID001')).toMatchObject({ kind: 'busy' });
    expect(requestOf(model, 'risottoVID2')).toEqual({ kind: 'idle' });
  });

  it('treats a completed request past its retention as not requested, the same as the recent requests', async () => {
    /** 하루를 나타내는 시간(ms). */
    const dayMs = 24 * 60 * 60 * 1000;
    const { model } = await openResults({}, [
      createCompletedJob({ createdAt: new Date(Date.now() - 8 * dayMs).toISOString(), jobId: 'job-old', retentionDays: 7, sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' }),
      createCompletedJob({ createdAt: new Date(Date.now() - 6 * dayMs).toISOString(), jobId: 'job-kept', retentionDays: 7, sourceUrl: 'https://www.youtube.com/watch?v=risottoVID2' }),
    ]);

    expect(model.getSnapshot().recentRequests.find((request) => request.jobId === 'job-old')?.state).toBe('expired');
    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'idle' });
    expect(requestOf(model, 'risottoVID2')).toEqual({ kind: 'done' });
  });

  it('shows the failure reason with a retry for a failure that can succeed, and retries with the same condition', async () => {
    const { dependencies, model } = await openResults({}, [
      createJob({ displayStatus: 'failed', errorCode: 'EXTRACTION_FAILED', jobId: 'job-a', message: '추출하지 못했어요.', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', status: 'failed' }),
    ]);

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'failed', message: '추출하지 못했어요.', retryable: true });

    await model.requestSearchResult('pastaVID001');

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'audio', quality: '192', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' }),
    );
  });

  it('gives only the reason and no request for a failure that would fail again, until the format or quality changes', async () => {
    const { dependencies, model } = await openResults({}, [
      createJob({ displayStatus: 'failed', errorCode: 'VIDEO_TOO_LARGE', jobId: 'job-a', message: '파일이 너무 커요.', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', status: 'failed' }),
    ]);

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'failed', message: '파일이 너무 커요.', retryable: false });

    await model.requestSearchResult('pastaVID001');
    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();

    await model.updateOption('bitrate', '128');

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'idle' });

    await model.requestSearchResult('pastaVID001');
    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledWith(expect.objectContaining({ quality: '128' }));
  });

  it('keeps the stage locked for a failure that would fail again when its result is put on the stage after reopening, until the quality changes', async () => {
    const { dependencies, model } = await openResults({}, [
      createJob({ displayStatus: 'failed', errorCode: 'VIDEO_TOO_LARGE', jobId: 'job-a', message: '파일이 너무 커요.', sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001', status: 'failed' }),
    ]);

    model.openSearchResult('pastaVID001');

    expect(model.getSnapshot()).toMatchObject({ canDownload: false, stageSource: { videoId: 'pastaVID001' } });

    await model.submitDownload();
    expect(dependencies.downloadJobs.submitJob).not.toHaveBeenCalled();

    await model.updateOption('bitrate', '128');

    expect(model.getSnapshot().canDownload).toBe(true);

    await model.submitDownload();
    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ quality: '128' }));
  });

  it('keeps a submit that never became a job as a failure of that result only, and allows retrying it', async () => {
    const { dependencies, model } = await openResults({
      downloadJobs: { submitJob: vi.fn().mockRejectedValueOnce(new DownloadJobSubmitError('unreachable', '서버에 연결하지 못했어요.')).mockResolvedValue(createJob({ sourceUrl: 'https://www.youtube.com/watch?v=pastaVID001' })) },
    });

    await model.requestSearchResult('pastaVID001');

    expect(requestOf(model, 'pastaVID001')).toEqual({ kind: 'failed', message: '서버에 연결하지 못했어요.', retryable: true });
    expect(requestOf(model, 'risottoVID2')).toEqual({ kind: 'idle' });

    await model.requestSearchResult('pastaVID001');

    expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(2);
    expect(requestOf(model, 'pastaVID001')).toMatchObject({ kind: 'busy' });
  });

  it('puts the video and its title on the stage when the thumbnail or title is chosen', async () => {
    const { model } = await openResults();

    model.openSearchResult('risottoVID2');

    expect(model.getSnapshot()).toMatchObject({
      options: { sourceUrl: 'https://www.youtube.com/watch?v=risottoVID2' },
      stageFilename: '크림 리조또',
      stageSource: { title: '크림 리조또', videoId: 'risottoVID2' },
      view: 'main',
    });
  });

  it('puts a supported video address typed in the search box on the stage without searching', async () => {
    const { dependencies, model } = await openResults();

    vi.mocked(dependencies.youtubeSearch.search).mockClear();
    await model.submitSearch(' https://youtu.be/abc123_DEF0 ');

    expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();
    expect(model.getSnapshot()).toMatchObject({
      options: { sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0' },
      stageSource: { videoId: 'abc123_DEF0' },
      view: 'main',
    });
    expect(model.getSnapshot().search.query).toBe('파스타');
  });

  it('searches for text that is not a supported video address', async () => {
    const { dependencies, model } = await openResults();

    await model.submitSearch('https://example.com/watch?v=abc123_DEF0');

    expect(dependencies.youtubeSearch.search).toHaveBeenLastCalledWith('https://example.com/watch?v=abc123_DEF0');
    expect(model.getSnapshot().view).toBe('search');
  });
});

describe('popup search restore', () => {
  /** 테스트용 검색 결과. */
  const results: YoutubeSearchResult = {
    kind: 'results',
    videos: [createSearchVideo({ title: '토마토 파스타', videoId: 'pastaVID001' })],
  };

  /** 같은 브라우저 세션에서 Popup을 다시 연다. 저장소와 권한만 이어지고 model은 새로 만든다. */
  async function reopen(
    previous: PopupDownloadModelDependencies,
    overrides: PopupDownloadModelDependencyOverrides = {},
  ) {
    /** 다시 연 Popup의 dependency. */
    const dependencies = createDependencies({
      ...overrides,
      searchSession: previous.searchSession,
      youtubeOverlay: { hasPermission: previous.youtubeOverlay.hasPermission, ...overrides.youtubeOverlay },
    });
    /** 다시 연 Popup model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    return { dependencies, model };
  }

  /** 권한이 있는 상태에서 검색을 마친 첫 Popup을 만든다. */
  async function searchOnce(result: YoutubeSearchResult, query = '토마토 파스타') {
    /** 첫 Popup의 dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: { search: vi.fn().mockResolvedValue(result) },
    });
    /** 첫 Popup model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');
    await model.submitSearch(query);

    return { dependencies, model };
  }

  it('shows the last search again when the popup opens on a tab that is not a YouTube video', async () => {
    /** 처음 연 Popup. */
    const first = await searchOnce(results);
    /** 다시 연 Popup. */
    const { dependencies, model } = await reopen(first.dependencies);

    expect(model.getSnapshot()).toMatchObject({ search: { query: '토마토 파스타', state: results }, view: 'search' });
    expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();
  });

  it.each(['empty', 'network-failed', 'page-unreadable'] as const)('shows the last %s outcome again', async (kind) => {
    /** 처음 연 Popup. */
    const first = await searchOnce({ kind });
    /** 다시 연 Popup. */
    const { model } = await reopen(first.dependencies);

    expect(model.getSnapshot()).toMatchObject({ search: { query: '토마토 파스타', state: { kind } }, view: 'search' });
  });

  it('keeps the stage on a YouTube video tab and shows the last results behind the search icon', async () => {
    /** 처음 연 Popup. */
    const first = await searchOnce(results);
    /** 다시 연 Popup. */
    const { model } = await reopen(first.dependencies, {
      tabs: {
        getCurrentTab: vi
          .fn()
          .mockResolvedValue({ title: '탭 영상 - YouTube', url: 'https://www.youtube.com/watch?v=abc123_DEF0' }),
      },
    });

    expect(model.getSnapshot()).toMatchObject({ stageSource: { videoId: 'abc123_DEF0' }, view: 'main' });

    model.openView('search');

    expect(model.getSnapshot()).toMatchObject({ search: { query: '토마토 파스타', state: results }, view: 'search' });
  });

  it('opens the paste field when there is neither a video tab nor a last search', async () => {
    /** 다시 연 Popup의 dependency. */
    const dependencies = createDependencies();
    /** Popup model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();

    expect(model.getSnapshot()).toMatchObject({ search: { query: '', state: { kind: 'idle' } }, stageSource: { kind: 'empty' }, view: 'main' });
  });

  it('keeps only the latest search', async () => {
    /** 처음 연 Popup. */
    const first = await searchOnce(results, '토마토 파스타');

    await first.model.submitSearch('김치찌개');

    expect(first.dependencies.searchSession.save).toHaveBeenLastCalledWith({ query: '김치찌개', result: results });
    await expect(first.dependencies.searchSession.load()).resolves.toEqual({ query: '김치찌개', result: results });
  });

  it('leaves the last search alone when a video address is typed in the search box', async () => {
    /** 처음 연 Popup. */
    const first = await searchOnce(results);

    vi.mocked(first.dependencies.searchSession.save).mockClear();
    await first.model.submitSearch('https://youtu.be/abc123_DEF0');

    expect(first.dependencies.searchSession.save).not.toHaveBeenCalled();
  });

  it('does not store the response of a search that a newer search replaced', async () => {
    /** 첫 검색 응답을 끝내는 함수. */
    let finishFirst: (result: YoutubeSearchResult) => void = () => {};
    /** Popup model dependency. */
    const dependencies = createDependencies({
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: {
        search: vi
          .fn()
          .mockImplementationOnce(() => new Promise<YoutubeSearchResult>((resolve) => { finishFirst = resolve; }))
          .mockResolvedValue({ kind: 'empty' }),
      },
    });
    /** Popup model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    /** 아직 끝나지 않은 첫 검색. */
    const firstSearch = model.submitSearch('토마토 파스타');

    await vi.waitFor(() => expect(model.getSnapshot().search.state.kind).toBe('loading'));
    await model.submitSearch('김치찌개');
    finishFirst(results);
    await firstSearch;

    await expect(dependencies.searchSession.load()).resolves.toEqual({ query: '김치찌개', result: { kind: 'empty' } });
  });

  describe('when the permission window closes the popup', () => {
    it('stores the query before asking Chrome for the permission', async () => {
      /** 권한 창의 답을 끝내는 함수. */
      let answerPermission: (granted: boolean) => void = () => {};
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: {
          hasPermission: vi.fn().mockResolvedValue(false),
          requestPermission: vi.fn(() => new Promise<boolean>((resolve) => { answerPermission = resolve; })),
        },
      });
      /** Popup model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      model.openView('search');
      await model.submitSearch('토마토 파스타');
      void model.allowSearchAccess('김치찌개');
      await vi.waitFor(() => expect(dependencies.youtubeOverlay.requestPermission).toHaveBeenCalledTimes(1));

      // 답이 오기 전에 이미 마지막 검색어가 남아 있어야 Popup이 닫혀도 이어 간다.
      await vi.waitFor(async () =>
        expect(await dependencies.searchSession.load()).toEqual({ query: '김치찌개', result: null }),
      );
      answerPermission(false);
    });

    it('searches the stored query when the popup is opened again with the permission', async () => {
      /** 처음 연 Popup. 안내에서 허용을 눌러 Popup이 닫힌 상태다. */
      const first = createDependencies({ youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(false), requestPermission: vi.fn(() => new Promise<boolean>(() => {})) } });
      /** 첫 Popup model. */
      const firstModel = createPopupDownloadModel(first);

      await firstModel.initialize();
      firstModel.openView('search');
      await firstModel.submitSearch('토마토 파스타');
      void firstModel.allowSearchAccess('토마토 파스타');

      /** 다시 연 Popup. 그 사이 권한이 허용됐다. */
      const { dependencies, model } = await reopen(first, {
        youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
        youtubeSearch: { search: vi.fn().mockResolvedValue(results) },
      });

      expect(model.getSnapshot()).toMatchObject({ view: 'search' });
      await vi.waitFor(() => expect(model.getSnapshot().search).toEqual({ query: '토마토 파스타', state: results }));
      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('토마토 파스타');
      await expect(dependencies.searchSession.load()).resolves.toEqual({ query: '토마토 파스타', result: results });
    });

    it('shows the loading state first while the stored query is searched', async () => {
      /** 처음 연 Popup. */
      const first = createDependencies({ youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(false) } });
      /** 첫 Popup model. */
      const firstModel = createPopupDownloadModel(first);

      await firstModel.initialize();
      await firstModel.submitSearch('토마토 파스타');

      /** 검색 응답을 끝내는 함수. */
      let finishSearch: (result: YoutubeSearchResult) => void = () => {};
      /** 다시 연 Popup. */
      const { model } = await reopen(first, {
        youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
        youtubeSearch: { search: vi.fn(() => new Promise<YoutubeSearchResult>((resolve) => { finishSearch = resolve; })) },
      });

      expect(model.getSnapshot()).toMatchObject({ search: { query: '토마토 파스타', state: { kind: 'loading' } }, view: 'search' });
      finishSearch(results);
      await vi.waitFor(() => expect(model.getSnapshot().search.state).toEqual(results));
    });

    it('keeps the explanation with the stored query when the permission is still missing', async () => {
      /** 처음 연 Popup. */
      const first = createDependencies({ youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(false) } });
      /** 첫 Popup model. */
      const firstModel = createPopupDownloadModel(first);

      await firstModel.initialize();
      await firstModel.submitSearch('토마토 파스타');

      /** 다시 연 Popup. */
      const { dependencies, model } = await reopen(first);

      expect(model.getSnapshot()).toMatchObject({ search: { query: '토마토 파스타', state: { kind: 'permission' } }, view: 'search' });
      expect(dependencies.youtubeSearch.search).not.toHaveBeenCalled();
    });

    it('does not override what the user already typed while the popup was starting', async () => {
      /** 초기화가 읽을 마지막 검색을 붙잡는 함수. */
      let releaseLoad: () => void = () => {};
      /** 다시 연 Popup의 dependency. */
      const dependencies = createDependencies({
        searchSession: {
          load: vi.fn(() => new Promise<StoredPopupSearch | null>((resolve) => { releaseLoad = () => resolve({ query: '토마토 파스타', result: results }); })),
        },
        youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
        youtubeSearch: { search: vi.fn().mockResolvedValue({ kind: 'empty' }) },
      });
      /** 다시 연 Popup model. */
      const model = createPopupDownloadModel(dependencies);
      /** 아직 끝나지 않은 초기화. */
      const initializing = model.initialize();

      model.openView('search');
      await model.submitSearch('김치찌개');
      releaseLoad();
      await initializing;

      expect(model.getSnapshot().search).toEqual({ query: '김치찌개', state: { kind: 'empty' } });
      expect(dependencies.youtubeSearch.search).toHaveBeenCalledExactlyOnceWith('김치찌개');
    });
  });

  it('still searches when the last search cannot be stored or read', async () => {
    /** Popup model dependency. */
    const dependencies = createDependencies({
      searchSession: {
        load: vi.fn().mockRejectedValue(new Error('읽기 실패')),
        save: vi.fn().mockRejectedValue(new Error('저장 실패')),
      },
      youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
      youtubeSearch: { search: vi.fn().mockResolvedValue(results) },
    });
    /** Popup model. */
    const model = createPopupDownloadModel(dependencies);

    await model.initialize();
    model.openView('search');
    await model.submitSearch('토마토 파스타');

    expect(model.getSnapshot()).toMatchObject({ search: { state: results }, view: 'search' });
  });

  describe('failures', () => {
    it.each(['network-failed', 'page-unreadable'] as const)('searches the same query again after a %s outcome', async (kind) => {
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
        youtubeSearch: { search: vi.fn().mockResolvedValueOnce({ kind }).mockResolvedValue(results) },
      });
      /** Popup model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      model.openView('search');
      await model.submitSearch('토마토 파스타');
      expect(model.getSnapshot().search.state).toEqual({ kind });

      await model.submitSearch(model.getSnapshot().search.query);

      expect(dependencies.youtubeSearch.search).toHaveBeenLastCalledWith('토마토 파스타');
      expect(model.getSnapshot().search.state).toEqual(results);
    });

    it('keeps pasting an address and requesting from the stage after a failed search', async () => {
      /** Popup model dependency. */
      const dependencies = createDependencies({
        youtubeOverlay: { hasPermission: vi.fn().mockResolvedValue(true) },
        youtubeSearch: { search: vi.fn().mockResolvedValue({ kind: 'network-failed' }) },
      });
      /** Popup model. */
      const model = createPopupDownloadModel(dependencies);

      await model.initialize();
      model.openView('search');
      await model.submitSearch('토마토 파스타');
      await model.submitSearch('https://youtu.be/abc123_DEF0');

      expect(model.getSnapshot()).toMatchObject({ canDownload: true, stageSource: { videoId: 'abc123_DEF0' }, view: 'main' });

      await model.submitDownload();

      expect(dependencies.downloadJobs.submitJob).toHaveBeenCalledTimes(1);
    });
  });
});

describe('popup progress border', () => {
  /** 테스트 기준 현재 시각. 최근 요청의 만료 판정에 쓴다. */
  const NOW = new Date('2026-06-25T00:00:00.000Z');

  /** 무대 영상의 처리 중 job. 진행률은 서버가 보낸 값 그대로 둔다. */
  function processingJob(progress: number | null): DownloadJob {
    return createJob({ displayStatus: 'processing', progress, status: 'processing' });
  }

  it('follows the stage video job: running while checking and waiting, filled with the real value, running while wrapping up, none when done', async () => {
    vi.useFakeTimers();

    try {
      /** 늦게 응답하는 job 제출. */
      const deferred = createDeferredSubmit();
      const { model, pushJobs } = createStageModel({ downloadJobs: { submitJob: deferred.submitJob } });

      await model.initialize();

      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'none' }, label: null });

      /** 진행 중인 제출. */
      const submit = model.submitDownload();

      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'running' }, label: '서버 확인 중' });

      deferred.resolve(createJob({ status: 'queued' }));
      await submit;

      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'running' }, label: '대기 중' });

      pushJobs([processingJob(null)]);
      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'running' }, label: '대기 중' });

      pushJobs([processingJob(42)]);
      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'filled', percent: 42 }, label: '받는 중' });

      pushJobs([processingJob(100)]);
      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'running' }, label: '마무리 중' });

      // 완료 덮개가 떠 있는 동안에도 테두리는 없다.
      pushJobs([createCompletedJob()]);
      expect(model.getSnapshot()).toMatchObject({ stagePhase: 'done', stageProgress: { border: { kind: 'none' } } });

      vi.advanceTimersByTime(1800);
      expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'none' }, label: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the same status sentence while the percentage grows so a screen reader is told only when the state changes', async () => {
    const { model, pushJobs } = createStageModel();

    await model.initialize();
    pushJobs([processingJob(null)]);

    expect(model.getSnapshot().status).toMatchObject({ kind: 'job-processing', message: '대기 중' });

    pushJobs([processingJob(7)]);
    /** 받는 중이 되었을 때의 안내 문장. */
    const receiving = model.getSnapshot().status;

    expect(receiving).toMatchObject({ kind: 'job-processing', message: '받는 중' });

    pushJobs([processingJob(8)]);
    pushJobs([processingJob(63)]);
    expect(model.getSnapshot().status).toEqual(receiving);

    pushJobs([processingJob(100)]);
    expect(model.getSnapshot().status).toMatchObject({ kind: 'job-processing', message: '마무리 중' });
  });

  it('shows no border for a failed stage video and for another video\'s progress', async () => {
    const { model, pushJobs } = createStageModel();

    await model.initialize();
    pushJobs([createJob({ jobId: 'job-other', progress: 42, sourceUrl: OTHER_VIDEO_URL, status: 'processing' })]);

    expect(model.getSnapshot().stageProgress).toEqual({ border: { kind: 'none' }, label: null });

    pushJobs([processingJob(42)]);
    pushJobs([createJob({ displayStatus: 'failed', errorCode: 'EXTRACTION_FAILED', message: '추출하지 못했어요.', progress: null, status: 'failed' })]);

    expect(model.getSnapshot()).toMatchObject({ stagePhase: 'failed', stageProgress: { border: { kind: 'none' } } });
  });

  describe('in the recent requests', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives every recent request the border and the written state of its job, with nothing for finished, expired and hidden failed ones', async () => {
      /** 같은 시각이 겹치지 않도록 분 단위로 나눈 생성 시각. */
      const at = (minute: number) => `2026-06-24T05:${String(minute).padStart(2, '0')}:00.000Z`;
      const { model } = createStageModel({
        downloadJobs: {
          getJobs: vi.fn().mockResolvedValue([
            createJob({ createdAt: at(39), jobId: 'job-queued', status: 'queued' }),
            createJob({ createdAt: at(38), displayStatus: 'processing', jobId: 'job-unknown', progress: null, status: 'processing' }),
            createJob({ createdAt: at(37), displayStatus: 'processing', jobId: 'job-receiving', progress: 42, status: 'processing' }),
            createJob({ createdAt: at(36), displayStatus: 'processing', jobId: 'job-wrapping', progress: 100, status: 'processing' }),
            createCompletedJob({ createdAt: at(35), jobId: 'job-completed' }),
            createCompletedJob({ createdAt: at(34), displayStatus: 'expired', jobId: 'job-expired' }),
            createJob({ createdAt: at(33), displayStatus: 'failed', errorCode: 'EXTRACTION_FAILED', jobId: 'job-failed', status: 'failed' }),
          ]),
        },
      });

      await model.initialize();

      expect(model.getSnapshot().recentRequests.map(({ jobId, progress, stateLabel }) => ({ jobId, progress, stateLabel }))).toEqual([
        { jobId: 'job-queued', progress: { border: { kind: 'running' }, label: '대기 중' }, stateLabel: '대기 중' },
        { jobId: 'job-unknown', progress: { border: { kind: 'running' }, label: '대기 중' }, stateLabel: '대기 중' },
        { jobId: 'job-receiving', progress: { border: { kind: 'filled', percent: 42 }, label: '받는 중' }, stateLabel: '받는 중' },
        { jobId: 'job-wrapping', progress: { border: { kind: 'running' }, label: '마무리 중' }, stateLabel: '마무리 중' },
        { jobId: 'job-completed', progress: { border: { kind: 'none' }, label: '완료' }, stateLabel: '완료' },
        { jobId: 'job-expired', progress: { border: { kind: 'none' }, label: null }, stateLabel: '만료됨' },
      ]);
    });

    it('moves a recent request border along with the job without re-reading the list', async () => {
      const { model, pushJobs } = createStageModel({ downloadJobs: { getJobs: vi.fn().mockResolvedValue([processingJob(10)]) } });

      await model.initialize();
      expect(model.getSnapshot().recentRequests[0]?.progress).toEqual({ border: { kind: 'filled', percent: 10 }, label: '받는 중' });

      pushJobs([processingJob(55)]);
      expect(model.getSnapshot().recentRequests[0]?.progress).toEqual({ border: { kind: 'filled', percent: 55 }, label: '받는 중' });
    });
  });
});
