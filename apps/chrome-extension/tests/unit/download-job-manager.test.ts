import { describe, expect, it, vi } from 'vitest';
import { type DownloadJob } from '../../src/domain/download-job/download-job';
import { type DownloadJobRetryInput } from '../../src/adapters/chrome/notifications';
import {
  type ActiveDownloadJobsStorageAdapter,
  type TrackedDownloadJobRecord,
} from '../../src/adapters/chrome/active-download-jobs-storage';
import {
  DownloadJobFailedError,
  FAST_POLL_INTERVAL_MS,
  MAX_RECENT_DOWNLOAD_JOBS,
  type RecentDownloadJobsStore,
  type DownloadJobManagerDependencies,
  type JobPollingScheduler,
  createDownloadJobManager,
  persistLatestJob,
} from '../../src/features/download-jobs/download-job-manager';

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

/** 테스트에서 폴링을 수동으로 진행시킬 수 있는 가짜 scheduler를 만든다. */
function createManualScheduler(): {
  scheduler: JobPollingScheduler;
  /** 대기 중인 예약이 몇 개 있는지. */
  pendingCount: () => number;
  /** 가장 먼저 예약된 콜백을 실행한다. */
  flushNext: () => void;
} {
  /** 예약된 콜백 목록. */
  const scheduled: { callback: () => void; delayMs: number }[] = [];

  return {
    scheduler: {
      scheduleDelay(callback, delayMs) {
        /** 이번 예약 항목. */
        const entry = { callback, delayMs };

        scheduled.push(entry);

        return function cancel() {
          /** 취소 대상 index. */
          const index = scheduled.indexOf(entry);

          if (index !== -1) {
            scheduled.splice(index, 1);
          }
        };
      },
    },
    pendingCount: () => scheduled.length,
    flushNext: () => {
      /** 실행할 가장 오래된 예약. */
      const next = scheduled.shift();

      next?.callback();
    },
  };
}

/** 대기 중인 promise 체인이 진행되도록 microtask queue를 여러 번 비운다. */
async function tick(times = 5): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

/** 테스트에서 저장 호출을 관찰할 수 있는 가짜 active jobs store를 만든다. */
function createFakeActiveJobsStore(
  initialRecords: TrackedDownloadJobRecord[] = [],
): Pick<ActiveDownloadJobsStorageAdapter, 'loadActiveJobs' | 'removeActiveJob' | 'saveActiveJob'> {
  /** jobId를 key로 하는 저장소 상태. */
  const recordsByJobId = new Map(initialRecords.map((record) => [record.job.jobId, record]));

  return {
    loadActiveJobs: vi.fn(async () => [...recordsByJobId.values()]),
    removeActiveJob: vi.fn(async (jobId: string) => {
      recordsByJobId.delete(jobId);
    }),
    saveActiveJob: vi.fn(async (record: TrackedDownloadJobRecord) => {
      recordsByJobId.set(record.job.jobId, record);
    }),
  };
}

/** 테스트에서 최근 job 목록 저장 호출을 관찰할 수 있는 가짜 store를 만든다. */
function createFakeRecentJobsStore(
  initialJobs: DownloadJob[] = [],
): RecentDownloadJobsStore & { jobs: DownloadJob[] } {
  /** 저장된 최근 job 목록. */
  const state = { jobs: [...initialJobs] };

  return {
    get jobs() {
      return state.jobs;
    },
    loadJobs: vi.fn(async () => [...state.jobs]),
    saveJobs: vi.fn(async (jobs: DownloadJob[]) => {
      state.jobs = [...jobs];
    }),
  };
}

/** 테스트용 job manager dependency를 만든다. */
function createDependencies(
  overrides: Partial<DownloadJobManagerDependencies> = {},
): DownloadJobManagerDependencies {
  return {
    activeJobsStore: createFakeActiveJobsStore(),
    downloads: {
      startDownload: vi.fn().mockResolvedValue(1),
    },
    myTubeExtractClient: {
      createDownloadJob: vi.fn().mockResolvedValue(createJob()),
      getDownloadJob: vi.fn().mockResolvedValue(createJob()),
    },
    notifications: {
      showCompleted: vi.fn().mockResolvedValue(undefined),
      showFailed: vi.fn().mockResolvedValue(undefined),
      subscribeRetry: vi.fn().mockReturnValue(() => {}),
    },
    scheduler: createManualScheduler().scheduler,
    ...overrides,
  };
}

describe('download job manager', () => {
  it('resolves immediately and auto-downloads when the job completes on creation', async () => {
    /** 생성 즉시 완료로 응답하는 job. */
    const completedJob = createJob({
      displayStatus: 'completed',
      downloadUrl: '/downloads/job-1/file',
      progress: 100,
      status: 'completed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(completedJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    /** 완료된 job 결과. */
    const result = await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      localFilename: 'my clip.mp3',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    expect(result.status).toBe('completed');
    expect(dependencies.myTubeExtractClient.getDownloadJob).not.toHaveBeenCalled();
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      'my clip.mp3',
    );
    expect(dependencies.notifications.showCompleted).toHaveBeenCalledWith(completedJob);
  });

  it('starts the local download without a filename when none is given', async () => {
    /** 생성 즉시 완료로 응답하는 job. */
    const completedJob = createJob({
      downloadUrl: '/downloads/job-1/file',
      status: 'completed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(completedJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      undefined,
    );
  });

  it('treats an expired completed job as a failure instead of downloading an empty URL', async () => {
    /** 이미 서버 보관 기간이 지난 job. */
    const expiredJob = createJob({
      displayStatus: 'expired',
      message: '보관 기간이 지났습니다. 다시 생성해 주세요.',
      status: 'completed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(expiredJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await expect(
      manager.submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        type: 'audio',
      }),
    ).rejects.toMatchObject({ message: '보관 기간이 지났습니다. 다시 생성해 주세요.' });

    expect(dependencies.notifications.showFailed).toHaveBeenCalledWith(
      expiredJob,
      expect.objectContaining({ quality: '192', type: 'audio' }),
    );
    expect(dependencies.notifications.showCompleted).not.toHaveBeenCalled();
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
  });

  it('polls at the fast interval and reports every status change until completion', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** 순서대로 반환할 job 상태 목록. */
    const jobStatuses = [
      createJob({ status: 'processing' }),
      createJob({
        downloadUrl: '/downloads/job-1/file',
        status: 'completed',
      }),
    ];
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })),
        getDownloadJob: vi.fn(() => Promise.resolve(jobStatuses.shift()!)),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);
    /** onStatusChange로 전달된 상태 목록. */
    const observedStatuses: string[] = [];

    /** 완료까지 이어지는 job 요청. */
    const submitPromise = manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      onStatusChange: (job) => observedStatuses.push(job.status),
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    // 생성 직후에는 아직 폴링 요청을 보내지 않고, 짧은 간격으로 예약만 해 둔다.
    await tick();
    expect(dependencies.myTubeExtractClient.getDownloadJob).not.toHaveBeenCalled();
    expect(manualScheduler.pendingCount()).toBe(1);

    manualScheduler.flushNext();
    await tick();
    expect(manualScheduler.pendingCount()).toBe(1);
    manualScheduler.flushNext();

    /** 완료된 job. */
    const result = await submitPromise;

    expect(result.status).toBe('completed');
    expect(observedStatuses).toEqual(['queued', 'processing', 'completed']);
    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledTimes(2);
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      undefined,
    );
  });

  it('schedules the next poll at the fast interval', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** scheduleDelay 호출을 관찰할 spy. */
    const scheduleDelaySpy = vi.fn(manualScheduler.scheduler.scheduleDelay);
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({ downloadUrl: '/downloads/job-1/file', status: 'completed' }),
        ),
      },
      scheduler: { scheduleDelay: scheduleDelaySpy },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    /** 완료까지 이어지는 job 요청. */
    const submitPromise = manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    await tick();
    manualScheduler.flushNext();
    await submitPromise;

    expect(scheduleDelaySpy).toHaveBeenCalledWith(expect.any(Function), FAST_POLL_INTERVAL_MS);
  });

  it('throws a distinguishable error carrying the failed job and does not start a download', async () => {
    /** 실패로 응답하는 job. */
    const failedJob = createJob({
      displayStatus: 'failed',
      errorCode: 'YOUTUBE_AUTH_REQUIRED',
      message: '로그인이 필요한 영상입니다.',
      status: 'failed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(failedJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    /** 실제로 던져진 오류. */
    const thrownError = await manager
      .submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        type: 'audio',
      })
      .catch((error: unknown) => error);

    expect(thrownError).toBeInstanceOf(DownloadJobFailedError);
    expect((thrownError as DownloadJobFailedError).message).toBe('로그인이 필요한 영상입니다.');
    expect((thrownError as DownloadJobFailedError).job).toBe(failedJob);
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
    expect(dependencies.notifications.showFailed).toHaveBeenCalledWith(
      failedJob,
      expect.objectContaining({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        type: 'audio',
      }),
    );
  });

  it('retries a failed job with the original URL, type, and quality from the notification action', async () => {
    /** 실패로 응답하는 비디오 job. */
    const failedJob = createJob({
      displayStatus: 'failed',
      errorCode: 'YOUTUBE_FORMAT_UNAVAILABLE',
      message: '선택한 화질을 사용할 수 없습니다.',
      quality: '1080',
      status: 'failed',
      type: 'video',
    });
    /** 재시도 후 생성되는 즉시 완료 job. */
    const retriedJob = createJob({
      downloadUrl: '/downloads/job-2/file',
      jobId: 'job-2',
      quality: '1080',
      status: 'completed',
      type: 'video',
    });
    /** job 생성 호출 순서. */
    const createDownloadJob = vi
      .fn()
      .mockResolvedValueOnce(failedJob)
      .mockResolvedValueOnce(retriedJob);
    /** 알림 버튼에서 manager로 재시도 입력을 전달하는 listener. */
    let retryListener:
      | ((retryInput: DownloadJobRetryInput) => void | Promise<unknown>)
      | undefined;
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob,
        getDownloadJob: vi.fn(),
      },
      notifications: {
        showCompleted: vi.fn().mockResolvedValue(undefined),
        showFailed: vi.fn().mockResolvedValue(undefined),
        subscribeRetry: vi.fn((listener) => {
          retryListener = listener;

          return () => {};
        }),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await expect(
      manager.submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '1080',
        sourceUrl: 'https://www.youtube.com/watch?v=original123',
        type: 'video',
      }),
    ).rejects.toBeInstanceOf(DownloadJobFailedError);

    /** 실패 알림에 저장된 재시도 입력. */
    const retryInput = vi.mocked(dependencies.notifications.showFailed).mock.calls[0]?.[1];

    expect(retryInput).toEqual({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '1080',
      sourceUrl: 'https://www.youtube.com/watch?v=original123',
      type: 'video',
    });
    expect(retryListener).toBeDefined();

    await retryListener!(retryInput!);

    expect(createDownloadJob).toHaveBeenNthCalledWith(2, {
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '1080',
      sourceUrl: 'https://www.youtube.com/watch?v=original123',
      type: 'video',
    });
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-2/file',
      undefined,
    );
  });

  it('tracks multiple concurrently submitted jobs independently', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** job별 응답. */
    const jobsById: Record<string, DownloadJob> = {
      'job-a': createJob({ jobId: 'job-a', status: 'queued' }),
      'job-b': createJob({ jobId: 'job-b', status: 'queued' }),
    };
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi
          .fn()
          .mockResolvedValueOnce(jobsById['job-a'])
          .mockResolvedValueOnce(jobsById['job-b']),
        getDownloadJob: vi.fn((_apiBaseUrl: string, jobId: string) =>
          Promise.resolve(jobsById[jobId]!),
        ),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    void manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=job-a',
      type: 'audio',
    });
    void manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=job-b',
      type: 'audio',
    });
    await tick();

    expect(manager.getJobs().map((job) => job.jobId).sort()).toEqual(['job-a', 'job-b']);

    // job-a만 완료 상태로 갱신되면, job-b는 계속 대기 중 상태로 남는다.
    jobsById['job-a'] = createJob({
      downloadUrl: '/downloads/job-a/file',
      jobId: 'job-a',
      status: 'completed',
    });
    manualScheduler.flushNext();
    await tick();

    /** job-a, job-b 상태 map. */
    const jobs = new Map(manager.getJobs().map((job) => [job.jobId, job]));

    expect(jobs.get('job-a')?.status).toBe('completed');
    expect(jobs.get('job-b')?.status).toBe('queued');
  });

  it('notifies subscribers whenever a tracked job changes', async () => {
    /** 완료로 응답하는 job. */
    const completedJob = createJob({
      downloadUrl: '/downloads/job-1/file',
      status: 'completed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(completedJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);
    /** 구독 listener. */
    const listener = vi.fn();

    manager.subscribe(listener);
    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    expect(listener).toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe', async () => {
    /** 완료로 응답하는 job. */
    const completedJob = createJob({
      downloadUrl: '/downloads/job-1/file',
      status: 'completed',
    });
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(completedJob),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);
    /** 구독 listener. */
    const listener = vi.fn();
    /** 구독 해제 함수. */
    const unsubscribe = manager.subscribe(listener);

    unsubscribe();
    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it('propagates a network/HTTP error from job creation without starting a download', async () => {
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockRejectedValue(new Error('Could not reach the server.')),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await expect(
      manager.submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        type: 'audio',
      }),
    ).rejects.toThrow('Could not reach the server.');
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
  });

  it('persists a job to the active jobs store while queued/processing and removes it once settled', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** active jobs store. */
    const activeJobsStore = createFakeActiveJobsStore();
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({ downloadUrl: '/downloads/job-1/file', status: 'completed' }),
        ),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    /** 완료까지 이어지는 job 요청. */
    const submitPromise = manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      localFilename: 'my clip.mp3',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    await tick();
    expect(activeJobsStore.saveActiveJob).toHaveBeenCalledWith(
      expect.objectContaining({
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: expect.objectContaining({ jobId: 'job-1', status: 'queued' }),
        localFilename: 'my clip.mp3',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      }),
    );

    manualScheduler.flushNext();
    await submitPromise;

    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-1');
  });

  it('removes a job from the active jobs store when it fails', async () => {
    /** active jobs store. */
    const activeJobsStore = createFakeActiveJobsStore();
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(
          createJob({ errorCode: 'UNKNOWN', status: 'failed' }),
        ),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager
      .submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
        type: 'audio',
      })
      .catch(() => {});

    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-1');
  });
});

describe('download job manager restart recovery', () => {
  it('resumes an active job even when the same job was loaded into recent history first', async () => {
    /** service worker 재시작 전 저장돼 있던 진행 중 job 기록. */
    const record: TrackedDownloadJobRecord = {
      apiBaseUrl: 'http://127.0.0.1:3030',
      job: createJob({ jobId: 'job-1', status: 'processing' }),
      localFilename: 'my clip.mp3',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    };
    /** active job과 최근 이력에 같은 snapshot이 함께 저장된 상태. */
    const activeJobsStore = createFakeActiveJobsStore([record]);
    const recentJobsStore = createFakeRecentJobsStore([record.job]);
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({
            displayStatus: 'completed',
            downloadUrl: '/downloads/job-1/file',
            jobId: 'job-1',
            status: 'completed',
          }),
        ),
      },
      recentJobsStore,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager.resumeTracking();

    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledWith(
      'http://127.0.0.1:3030',
      'job-1',
    );
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      'my clip.mp3',
    );
    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-1');
  });

  it('immediately re-checks a resumed job before waiting for the next scheduled poll', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** service worker 재시작 전 저장돼 있던 진행 중 job 기록. */
    const activeJobsStore = createFakeActiveJobsStore([
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({ jobId: 'job-1', status: 'processing' }),
        localFilename: 'my clip.mp3',
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      },
    ]);
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({ downloadUrl: '/downloads/job-1/file', jobId: 'job-1', status: 'completed' }),
        ),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager.resumeTracking();

    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledWith(
      'http://127.0.0.1:3030',
      'job-1',
    );
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      'my clip.mp3',
    );
    expect(manager.getJobs().map((job) => job.jobId)).toEqual(['job-1']);
    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-1');
  });

  it('keeps polling a resumed job at the fast interval until it settles', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** 순서대로 반환할 job 상태 목록. */
    const jobStatuses = [
      createJob({ jobId: 'job-1', status: 'processing' }),
      createJob({ downloadUrl: '/downloads/job-1/file', jobId: 'job-1', status: 'completed' }),
    ];
    /** service worker 재시작 전 저장돼 있던 진행 중 job 기록. */
    const activeJobsStore = createFakeActiveJobsStore([
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({ jobId: 'job-1', status: 'processing' }),
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      },
    ]);
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn(() => Promise.resolve(jobStatuses.shift()!)),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    /** 재개된 추적이 끝날 때까지 이어지는 promise. */
    const resumePromise = manager.resumeTracking();

    // 재개 직후 즉시 한 번 확인하고, 여전히 진행 중이면 그다음부터 일반 폴링 간격을 기다린다.
    await tick();
    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledTimes(1);
    expect(manualScheduler.pendingCount()).toBe(1);

    manualScheduler.flushNext();
    await resumePromise;

    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledTimes(2);
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-1/file',
      undefined,
    );
  });

  it('does not re-poll a job that was already completed or failed before the restart', async () => {
    /** service worker 재시작 전 저장돼 있던, 이미 끝난 job 기록. */
    const activeJobsStore = createFakeActiveJobsStore([
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({
          downloadUrl: '/downloads/job-1/file',
          jobId: 'job-1',
          status: 'completed',
        }),
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      },
    ]);
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager.resumeTracking();

    expect(dependencies.myTubeExtractClient.getDownloadJob).not.toHaveBeenCalled();
    expect(dependencies.downloads.startDownload).not.toHaveBeenCalled();
    expect(manager.getJobs()).toEqual([]);
    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-1');
  });

  it('does not start a duplicate polling loop when resumeTracking runs again for an in-flight job', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** service worker 재시작 전 저장돼 있던 진행 중 job 기록. */
    const activeJobsStore = createFakeActiveJobsStore([
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({ jobId: 'job-1', status: 'processing' }),
        sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      },
    ]);
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn().mockResolvedValue(createJob({ jobId: 'job-1', status: 'processing' })),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    void manager.resumeTracking();
    await tick();
    // 첫 번째 재개 호출이 아직 진행 중(처리 중 상태로 대기)인 동안 다시 호출된다.
    void manager.resumeTracking();
    await tick();

    expect(dependencies.myTubeExtractClient.getDownloadJob).toHaveBeenCalledTimes(1);
  });

  it('resumes multiple unfinished jobs independently', async () => {
    /** service worker 재시작 전 저장돼 있던 진행 중 job 기록들. */
    const activeJobsStore = createFakeActiveJobsStore([
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({ jobId: 'job-a', status: 'queued' }),
        sourceUrl: 'https://www.youtube.com/watch?v=job-a',
      },
      {
        apiBaseUrl: 'http://127.0.0.1:3030',
        job: createJob({ jobId: 'job-b', status: 'processing' }),
        sourceUrl: 'https://www.youtube.com/watch?v=job-b',
      },
    ]);
    /** job별 응답. */
    const jobsById: Record<string, DownloadJob> = {
      'job-a': createJob({ downloadUrl: '/downloads/job-a/file', jobId: 'job-a', status: 'completed' }),
      'job-b': createJob({ errorCode: 'UNKNOWN', jobId: 'job-b', status: 'failed' }),
    };
    /** job manager dependency. */
    const dependencies = createDependencies({
      activeJobsStore,
      myTubeExtractClient: {
        createDownloadJob: vi.fn(),
        getDownloadJob: vi.fn((_apiBaseUrl: string, jobId: string) =>
          Promise.resolve(jobsById[jobId]!),
        ),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    await manager.resumeTracking();

    expect(manager.getJobs().map((job) => job.jobId).sort()).toEqual(['job-a', 'job-b']);
    expect(dependencies.downloads.startDownload).toHaveBeenCalledWith(
      '/downloads/job-a/file',
      undefined,
    );
    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-a');
    expect(activeJobsStore.removeActiveJob).toHaveBeenCalledWith('job-b');
  });
});

describe('download job manager recent jobs retention', () => {
  it('removes the oldest completed job when the terminal list reaches six jobs', async () => {
    /** 최근 job 저장소. */
    const recentJobsStore = createFakeRecentJobsStore();
    /** 순서대로 생성할 완료 job 목록. */
    const completedJobs = Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS + 1 }, (_, index) =>
      createJob({
        createdAt: `2026-06-24T05:32:0${index + 1}.000Z`,
        displayStatus: 'completed',
        downloadUrl: `/downloads/job-${index + 1}/file`,
        jobId: `job-${index + 1}`,
        progress: 100,
        status: 'completed',
      }),
    );
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockImplementation(() =>
          Promise.resolve(completedJobs.shift()),
        ),
        getDownloadJob: vi.fn(),
      },
      recentJobsStore,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    for (let index = 0; index < MAX_RECENT_DOWNLOAD_JOBS + 1; index += 1) {
      await manager.submitJob({
        apiBaseUrl: 'http://127.0.0.1:3030',
        quality: '192',
        sourceUrl: `https://www.youtube.com/watch?v=job-${index + 1}`,
        type: 'audio',
      });
    }

    expect(manager.getJobs().map((job) => job.jobId)).toEqual([
      'job-6',
      'job-5',
      'job-4',
      'job-3',
      'job-2',
    ]);
    expect(recentJobsStore.jobs).toEqual(manager.getJobs());
  });

  it('keeps up to five failed jobs and five other jobs separately so failures never take a visible request slot', async () => {
    /** 서로 다른 영상의 실패 job 6건(가장 오래된 것부터)과 완료 job 5건이 섞여 저장돼 있다. */
    const initialJobs = [
      ...Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS + 1 }, (_, index) =>
        createJob({
          createdAt: `2026-06-24T05:40:0${index}.000Z`,
          displayStatus: 'failed',
          jobId: `failed-${index}`,
          sourceUrl: `https://www.youtube.com/watch?v=failedVID0${index}`,
          status: 'failed',
        }),
      ),
      ...Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS }, (_, index) =>
        createJob({
          createdAt: `2026-06-24T05:30:0${index}.000Z`,
          displayStatus: 'completed',
          downloadUrl: `/downloads/done-${index}/file`,
          jobId: `done-${index}`,
          sourceUrl: `https://www.youtube.com/watch?v=doneVIDEO0${index}`,
          status: 'completed',
        }),
      ),
    ];
    /** 최근 job 저장소. */
    const recentJobsStore = createFakeRecentJobsStore(initialJobs);
    /** job manager. */
    const manager = createDownloadJobManager(
      createDependencies({
        myTubeExtractClient: {
          createDownloadJob: vi.fn().mockResolvedValue(
            createJob({
              createdAt: '2026-06-24T05:50:00.000Z',
              displayStatus: 'completed',
              downloadUrl: '/downloads/done-new/file',
              jobId: 'done-new',
              sourceUrl: 'https://www.youtube.com/watch?v=doneVIDnew1',
              status: 'completed',
            }),
          ),
          getDownloadJob: vi.fn(),
        },
        recentJobsStore,
      }),
    );

    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=done-new',
      type: 'audio',
    });

    /** 보관된 job ID. */
    const keptIds = manager.getJobs().map((job) => job.jobId);

    // 실패 6건 중 가장 오래된 1건만 빠지고, 보이는 요청은 6건째가 들어와 가장 오래된 1건이 빠진다.
    expect(keptIds.filter((id) => id.startsWith('failed-')).sort()).toEqual([
      'failed-1',
      'failed-2',
      'failed-3',
      'failed-4',
      'failed-5',
    ]);
    expect(keptIds.filter((id) => id.startsWith('done-')).sort()).toEqual([
      'done-1',
      'done-2',
      'done-3',
      'done-4',
      'done-new',
    ]);
    expect(recentJobsStore.jobs).toEqual(manager.getJobs());
  });

  it('does not let a newly failed job push a completed job out of the list', async () => {
    /** 완료 5건이 이미 저장돼 있다. */
    const initialJobs = Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS }, (_, index) =>
      createJob({
        createdAt: `2026-06-24T05:30:0${index}.000Z`,
        displayStatus: 'completed',
        downloadUrl: `/downloads/done-${index}/file`,
        jobId: `done-${index}`,
        status: 'completed',
      }),
    );
    /** job manager. */
    const manager = createDownloadJobManager(
      createDependencies({
        myTubeExtractClient: {
          createDownloadJob: vi.fn().mockResolvedValue(
            createJob({
              createdAt: '2026-06-24T05:50:00.000Z',
              displayStatus: 'failed',
              errorCode: 'VIDEO_TOO_LARGE',
              jobId: 'failed-new',
              status: 'failed',
            }),
          ),
          getDownloadJob: vi.fn(),
        },
        recentJobsStore: createFakeRecentJobsStore(initialJobs),
      }),
    );

    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=failed-new',
      type: 'audio',
    }).catch(() => {});

    expect(manager.getJobs().map((job) => job.jobId)).toEqual([
      'failed-new',
      'done-4',
      'done-3',
      'done-2',
      'done-1',
      'done-0',
    ]);
  });

  it('does not bring an old failure back after newer completed jobs push out the later success of the same video', async () => {
    /** 실패했다가 다시 요청해 성공한 영상 주소. */
    const retriedUrl = 'https://www.youtube.com/watch?v=retriedVID1';
    /** 접수 순서대로 돌려줄 job. 같은 영상의 실패와 성공 뒤에 다른 영상 5건이 완료된다. */
    const settledJobs = [
      createJob({
        createdAt: '2026-06-24T05:30:00.000Z',
        displayStatus: 'failed',
        errorCode: 'EXTRACTION_FAILED',
        jobId: 'retried-failed',
        sourceUrl: retriedUrl,
        status: 'failed',
      }),
      createJob({
        createdAt: '2026-06-24T05:31:00.000Z',
        displayStatus: 'completed',
        downloadUrl: '/downloads/retried-done/file',
        jobId: 'retried-done',
        sourceUrl: retriedUrl,
        status: 'completed',
      }),
      ...Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS }, (_, index) =>
        createJob({
          createdAt: `2026-06-24T05:40:0${index}.000Z`,
          displayStatus: 'completed',
          downloadUrl: `/downloads/other-${index}/file`,
          jobId: `other-${index}`,
          sourceUrl: `https://www.youtube.com/watch?v=otherVIDEO${index}`,
          status: 'completed',
        }),
      ),
    ];
    /** 최근 job 저장소. */
    const recentJobsStore = createFakeRecentJobsStore();
    /** job manager. */
    const manager = createDownloadJobManager(
      createDependencies({
        myTubeExtractClient: {
          createDownloadJob: vi.fn().mockImplementation(() => Promise.resolve(settledJobs.shift())),
          getDownloadJob: vi.fn(),
        },
        recentJobsStore,
      }),
    );

    for (let count = settledJobs.length; count > 0; count -= 1) {
      await manager
        .submitJob({
          apiBaseUrl: 'http://127.0.0.1:3030',
          quality: '192',
          sourceUrl: retriedUrl,
          type: 'audio',
        })
        .catch(() => {});
    }

    expect(recentJobsStore.jobs.map((job) => job.jobId)).toEqual([
      'other-4',
      'other-3',
      'other-2',
      'other-1',
      'other-0',
    ]);
  });

  it('keeps every unsettled job even when more than five jobs are active', async () => {
    /** 최근 job 저장소에 이미 진행 중인 5건이 있다. */
    const initialJobs = Array.from({ length: MAX_RECENT_DOWNLOAD_JOBS }, (_, index) =>
      createJob({
        createdAt: `2026-06-24T05:32:0${index + 1}.000Z`,
        jobId: `job-${index + 1}`,
        status: 'processing',
      }),
    );
    /** 최근 job 저장소. */
    const recentJobsStore = createFakeRecentJobsStore(initialJobs);
    /** 수동 폴링 scheduler. */
    const manualScheduler = createManualScheduler();
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(
          createJob({
            createdAt: '2026-06-24T05:32:06.000Z',
            jobId: 'job-6',
            status: 'queued',
          }),
        ),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({
            downloadUrl: '/downloads/job-6/file',
            jobId: 'job-6',
            status: 'completed',
          }),
        ),
      },
      recentJobsStore,
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);

    const submitPromise = manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=job-6',
      type: 'audio',
    });
    await tick(10);

    expect(manager.getJobs().map((job) => job.jobId)).toEqual([
      'job-6',
      'job-5',
      'job-4',
      'job-3',
      'job-2',
      'job-1',
    ]);

    // 활성 job은 자동 제거하지 않는다 — 완료된 뒤에는 새로 settled된 job만 정책 대상이 된다.
    manualScheduler.flushNext();
    await submitPromise;
  });
});

describe('persistLatestJob', () => {
  it('saves the most recently updated job whenever the manager changes', async () => {
    /** 폴링을 수동으로 진행시키는 가짜 scheduler. */
    const manualScheduler = createManualScheduler();
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(createJob({ status: 'queued' })),
        getDownloadJob: vi.fn().mockResolvedValue(
          createJob({ downloadUrl: '/downloads/job-1/file', status: 'completed' }),
        ),
      },
      scheduler: manualScheduler.scheduler,
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);
    /** save로 전달된 job 목록. */
    const savedJobs: DownloadJob[] = [];

    persistLatestJob(manager, (job) => savedJobs.push(job));

    /** 완료까지 이어지는 job 요청. */
    const submitPromise = manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    await tick();
    manualScheduler.flushNext();
    await submitPromise;

    expect(savedJobs.map((job) => job.status)).toEqual(['queued', 'completed']);
  });

  it('stops saving after the returned unsubscribe is called', async () => {
    /** job manager dependency. */
    const dependencies = createDependencies({
      myTubeExtractClient: {
        createDownloadJob: vi.fn().mockResolvedValue(
          createJob({ downloadUrl: '/downloads/job-1/file', status: 'completed' }),
        ),
        getDownloadJob: vi.fn(),
      },
    });
    /** job manager. */
    const manager = createDownloadJobManager(dependencies);
    /** save spy. */
    const save = vi.fn();
    /** 구독 해제 함수. */
    const unsubscribe = persistLatestJob(manager, save);

    unsubscribe();
    await manager.submitJob({
      apiBaseUrl: 'http://127.0.0.1:3030',
      quality: '192',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      type: 'audio',
    });

    expect(save).not.toHaveBeenCalled();
  });
});
