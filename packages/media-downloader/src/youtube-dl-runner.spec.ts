import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { runYoutubeDl } from './youtube-dl-runner';

/** 테스트에서 yt-dlp child process를 대신하는 최소 표면. */
type FakeYoutubeDlProcess = EventEmitter & {
  /** 취소 시 호출 여부. */
  kill: () => void;
  /** stdout stream. */
  stdout: PassThrough;
  /** stderr stream. */
  stderr: PassThrough;
  /** tinyspawn Promise rejection handler. */
  catch: (listener: (error: Error) => void) => void;
};

/** 테스트용 child process를 만든다. */
function createFakeProcess() {
  /** promise rejection listener. */
  let rejectionListener: ((error: Error) => void) | undefined;
  /** 테스트용 child process. */
  const process = Object.assign(new EventEmitter(), {
    catch(listener: (error: Error) => void) {
      rejectionListener = listener;
    },
    kill() {},
    stderr: new PassThrough(),
    stdout: new PassThrough(),
  }) as FakeYoutubeDlProcess;

  return {
    /** tinyspawn Promise rejection을 재현한다. */
    rejectPromise(error: Error) {
      rejectionListener?.(error);
    },
    process,
  };
}

test('non-empty output and close code 0 completes one yt-dlp attempt', async () => {
  /** isolated output directory. */
  const workDir = await mkdtemp(join(tmpdir(), 'media-runner-test-'));
  /** expected final output path. */
  const outputPath = join(workDir, 'output.mp4');
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath,
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: outputPath },
  });

  await writeFile(outputPath, 'video');
  fake.process.emit('close', 0, null);

  await assert.doesNotReject(result);
  await rm(workDir, { force: true, recursive: true });
});

test('non-zero close preserves bounded diagnostic tails', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.process.stderr.write('ERROR: upstream failed\n');
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.exitCode, 1);
    assert.match(String(diagnostic?.stderrTail), /upstream failed/);
    return true;
  });
});

test('close code 0 without a final output rejects instead of creating a false success', async () => {
  /** isolated output directory. */
  const workDir = await mkdtemp(join(tmpdir(), 'media-runner-test-'));
  /** deliberately absent final output path. */
  const outputPath = join(workDir, 'not-created.mp4');
  try {
    /** fake child process controls. */
    const fake = createFakeProcess();
    /** runner completion promise. */
    const result = runYoutubeDl({
      execute: () => fake.process,
      outputPath,
      sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
      youtubeOptions: { output: outputPath },
    });

    fake.process.emit('close', 0, null);

    await assert.rejects(result, (error: unknown) => {
      /** runner diagnostic candidate. */
      const diagnostic = (error as { diagnostic?: Record<string, unknown> })
        .diagnostic;

      assert.equal(diagnostic?.reason, 'output-missing');
      return true;
    });
  } finally {
    await rm(workDir, { force: true, recursive: true });
  }
});

test('non-zero close with a TransportError stderr classifies as network-unreachable', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  // yt-dlp 2026.07.04로 실제 프록시를 끊어 재현한 stderr 원문.
  fake.process.stderr.write(
    "ERROR: [youtube] abc123_DEF0: Unable to download API page: [Errno 61] Connection refused (caused by TransportError('[Errno 61] Connection refused'))\n",
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'network-unreachable');
    return true;
  });
});

test('non-zero close with a URLError stderr classifies as network-unreachable', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.process.stderr.write(
    "ERROR: Unable to download webpage: <urlopen error [Errno 101] Network is unreachable> (caused by URLError(OSError(101, 'Network is unreachable')))\n",
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'network-unreachable');
    return true;
  });
});

test('non-zero close with a DNS failure stderr classifies as network-unreachable', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.process.stderr.write(
    'ERROR: Unable to download webpage: Temporary failure in name resolution\n',
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'network-unreachable');
    return true;
  });
});

test('non-zero close with a macOS DNS failure stderr classifies as network-unreachable', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  // macOS에서 DNS를 해석 못 하는 프록시로 실제 재현한 stderr 원문.
  fake.process.stderr.write(
    "ERROR: Unable to download webpage: [Errno 8] nodename nor servname provided, or not known (caused by TransportError('[Errno 8] nodename nor servname provided, or not known'))\n",
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'network-unreachable');
    return true;
  });
});

test('non-zero close with a getaddrinfo failure stderr classifies as network-unreachable', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  // Linux glibc 계열에서 흔한 getaddrinfo 실패 stderr 형태.
  fake.process.stderr.write(
    'ERROR: Unable to download webpage: [Errno -3] Temporary failure in name resolution (caused by socket.gaierror via getaddrinfo)\n',
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'network-unreachable');
    return true;
  });
});

test('non-zero close with embed-disabled stderr avoids client fallback', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.process.stderr.write(
    'ERROR: Playback on other websites has been disabled by the video owner\n',
  );
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'embed-disabled');
    return true;
  });
});

test('non-zero close with an allowlisted format failure requests a client switch', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.process.stderr.write('ERROR: Requested format is not available\n');
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.reason, 'client-switch-required');
    return true;
  });
});

test('promise rejection is handled until close supplies the final process outcome', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  fake.rejectPromise(new Error('tinyspawn rejection'));
  fake.process.emit('close', 1, null);

  await assert.rejects(result, (error: unknown) => {
    /** runner diagnostic candidate. */
    const diagnostic = (error as { diagnostic?: Record<string, unknown> })
      .diagnostic;

    assert.equal(diagnostic?.exitCode, 1);
    return true;
  });
});

/** 진행률을 받는 runner를 fake process와 함께 시작한다. */
function startProgressRun() {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner가 알린 진행률 순서. */
  const reported: number[] = [];
  /** 실행에 실제로 전달된 yt-dlp 옵션. */
  let executedOptions: Record<string, unknown> = {};
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: (_sourceUrl, youtubeOptions) => {
      executedOptions = youtubeOptions;
      return fake.process;
    },
    onProgress: (progress) => reported.push(progress),
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { format: 'best', output: '/tmp/output.mp4' },
  });

  return { executedOptions, fake, reported, result };
}

/** yt-dlp 2026.08.19가 다운로드 전에 내보내는 두 트랙 계획 줄. */
const TWO_TRACK_PLAN_LINE =
  'MYTUBE_PLAN [{"format_id": "399", "filesize": 800, "filesize_approx": 799}, {"format_id": "251", "filesize": 200, "filesize_approx": 198}]\n';

/** 단일 파일 다운로드의 계획 줄. */
const SINGLE_TRACK_PLAN_LINE = 'MYTUBE_PLAN []\n';

/** yt-dlp 2026.08.19와 같은 모양의 진행률 줄을 만든다. */
function progressLine(
  formatId: string,
  progress: Record<string, number | string>,
) {
  return `MYTUBE_PROGRESS ${JSON.stringify([progress, { format_id: formatId }])}\n`;
}

/** 실패로 끝난 실행의 server-only diagnostic을 읽는다. */
async function readDiagnostic(result: Promise<void>) {
  /** runner가 거부한 오류. */
  const error = await result.then(
    () => assert.fail('runner must reject'),
    (reason: unknown) => reason,
  );

  return (error as { diagnostic: Record<string, unknown> }).diagnostic;
}

test('progress of separate video and audio tracks counts against their combined size', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(TWO_TRACK_PLAN_LINE);
  fake.process.stdout.write(
    progressLine('399', {
      downloaded_bytes: 400,
      status: 'downloading',
      total_bytes: 800,
    }),
  );
  fake.process.stdout.write(
    progressLine('399', {
      downloaded_bytes: 800,
      status: 'finished',
      total_bytes: 800,
    }),
  );
  fake.process.stdout.write(
    progressLine('251', {
      downloaded_bytes: 100,
      status: 'downloading',
      total_bytes: 200,
    }),
  );
  fake.process.stdout.write(
    progressLine('251', {
      downloaded_bytes: 200,
      status: 'finished',
      total_bytes: 200,
    }),
  );
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, [40, 80, 90, 100]);
});

test('a single file counts against its own size and reports 100 only after it finishes', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(SINGLE_TRACK_PLAN_LINE);
  for (const downloaded_bytes of [0, 4, 5, 999, 1000]) {
    fake.process.stdout.write(
      progressLine('251', {
        downloaded_bytes,
        status: 'downloading',
        total_bytes: 1000,
      }),
    );
  }
  assert.deepEqual(reported, [0, 99]);

  fake.process.stdout.write(
    progressLine('251', {
      downloaded_bytes: 1000,
      status: 'finished',
      total_bytes: 1000,
    }),
  );
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, [0, 99, 100]);
});

test('progress never goes back when received bytes or the estimated size change', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(SINGLE_TRACK_PLAN_LINE);
  for (const [downloaded_bytes, total_bytes_estimate] of [
    [300, 1000],
    [350, 2000],
    [100, 1000],
    [900, 2000],
  ]) {
    fake.process.stdout.write(
      progressLine('hls-1', {
        downloaded_bytes,
        status: 'downloading',
        total_bytes_estimate,
      }),
    );
  }
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, [30, 45]);
});

test('a track that was already downloaded before a retry counts as received', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(TWO_TRACK_PLAN_LINE);
  fake.process.stdout.write(
    progressLine('399', { status: 'finished', total_bytes: 800 }),
  );
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, [80]);
});

test('no progress is reported while the size of any track is unknown', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(
    'MYTUBE_PLAN [{"format_id": "399", "filesize": 800}, {"format_id": "251"}]\n',
  );
  fake.process.stdout.write(
    progressLine('399', {
      downloaded_bytes: 400,
      status: 'downloading',
      total_bytes: 800,
    }),
  );
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, []);
});

test('no progress is reported when the track plan is missing', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();

  fake.process.stdout.write(
    progressLine('399', {
      downloaded_bytes: 800,
      status: 'finished',
      total_bytes: 800,
    }),
  );
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.deepEqual(reported, []);
});

test('progress lines split across chunks are read and kept out of the failure diagnostic', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { fake, reported, result } = startProgressRun();
  /** 여러 chunk로 나뉘어 도착할 진행률 줄. */
  const splitLine = progressLine('251', {
    downloaded_bytes: 100,
    status: 'downloading',
    total_bytes: 1000,
  });

  fake.process.stdout.write('[youtube] abc123_DEF0: Downloading webpage\n');
  fake.process.stdout.write(SINGLE_TRACK_PLAN_LINE);
  fake.process.stdout.write(splitLine.slice(0, 30));
  fake.process.stdout.write(splitLine.slice(30));
  for (let step = 2; step <= 40; step += 1) {
    fake.process.stdout.write(
      progressLine('251', {
        downloaded_bytes: step * 10,
        status: 'downloading',
        total_bytes: 1000,
      }),
    );
  }
  fake.process.stdout.write('[download] Got error: timed out');
  fake.process.emit('close', 1, null);

  /** 실패 진단. */
  const diagnostic = await readDiagnostic(result);

  assert.equal(reported[0], 10);
  assert.equal(reported.at(-1), 40);
  assert.equal(
    diagnostic.stdoutTail,
    '[youtube] abc123_DEF0: Downloading webpage\n[download] Got error: timed out',
  );
});

test('progress output is requested only when a caller listens to it', async () => {
  /** 진행률을 받는 실행과 관찰값. */
  const { executedOptions, fake, result } = startProgressRun();
  fake.process.emit('close', 1, null);
  await readDiagnostic(result);

  assert.equal(executedOptions.format, 'best');
  assert.equal(executedOptions.newline, true);
  assert.equal(executedOptions.quiet, false);

  /** 진행률을 듣지 않는 실행의 fake process. */
  const silentFake = createFakeProcess();
  /** 진행률을 듣지 않는 실행에 전달된 옵션. */
  let silentOptions: Record<string, unknown> = {};
  /** 진행률을 듣지 않는 실행 결과. */
  const silentResult = runYoutubeDl({
    execute: (_sourceUrl, youtubeOptions) => {
      silentOptions = youtubeOptions;
      return silentFake.process;
    },
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });
  silentFake.process.emit('close', 1, null);
  await readDiagnostic(silentResult);

  assert.deepEqual(silentOptions, { output: '/tmp/output.mp4' });
});

test('carriage-return progress of a silent run stays within the bounded diagnostic tail', async () => {
  /** fake child process controls. */
  const fake = createFakeProcess();
  /** runner completion promise. */
  const result = runYoutubeDl({
    execute: () => fake.process,
    outputPath: '/tmp/output.mp4',
    sourceUrl: 'https://www.youtube.com/watch?v=abc123_DEF0',
    youtubeOptions: { output: '/tmp/output.mp4' },
  });

  for (let percent = 0; percent < 100; percent += 1) {
    fake.process.stdout.write(`\r[download] ${percent}%`);
  }
  fake.process.emit('close', 1, null);

  /** 줄 단위로 나눈 stdout 진단. */
  const stdoutLines = String((await readDiagnostic(result)).stdoutTail).split(
    '\n',
  );

  assert.equal(stdoutLines.length, 12);
  assert.equal(stdoutLines.at(-1), '[download] 99%');
});
