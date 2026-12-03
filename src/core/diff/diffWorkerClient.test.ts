import { describe, expect, it } from 'vitest';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  extractDiffSampleRegions,
  type PixelBuffer,
} from './pixelDiffEngine';
import {
  createDiffWorkerHandler,
  DiffCancelledError,
  isDiffCancelledError,
  type DiffWorkerRequest,
  type DiffWorkerResponse,
  type TransferablePixelBuffer,
} from './diffWorkerProtocol';
import { DiffWorkerClient, type WorkerLike } from './diffWorkerClient';

function makeSolidBuffer(
  width: number,
  height: number,
  rgba: [number, number, number, number],
): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    data[idx] = rgba[0];
    data[idx + 1] = rgba[1];
    data[idx + 2] = rgba[2];
    data[idx + 3] = rgba[3];
  }
  return { width, height, data };
}

function makeShiftedSquareBuffer(
  width: number,
  height: number,
  squareX: number,
  squareY: number,
  size: number,
): PixelBuffer {
  const buf = makeSolidBuffer(width, height, [16, 20, 28, 255]);
  for (let y = squareY; y < Math.min(height, squareY + size); y += 1) {
    for (let x = squareX; x < Math.min(width, squareX + size); x += 1) {
      if (x < 0 || y < 0) continue;
      const idx = (y * width + x) * 4;
      buf.data[idx] = 240;
      buf.data[idx + 1] = 245;
      buf.data[idx + 2] = 250;
    }
  }
  return buf;
}

function toTransferable(buf: PixelBuffer): TransferablePixelBuffer {
  return {
    width: buf.width,
    height: buf.height,
    buffer: new Uint8ClampedArray(buf.data).buffer,
  };
}

/**
 * Deterministic in-memory WorkerLike harness backed by the real createDiffWorkerHandler.
 * Allows queuing responses to simulate async 4K/8K computation and out-of-order / slider coalescing.
 */
class FakeWorkerTransport implements WorkerLike {
  onmessage: ((event: { data: DiffWorkerResponse }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  readonly postedMessages: Array<{ message: DiffWorkerRequest; transfer?: Transferable[] }> = [];
  terminated = false;

  private readonly pendingDeliveries: Array<() => void> = [];
  private readonly handler: (request: DiffWorkerRequest) => void;
  private manualFlush = false;

  constructor(options?: { manualFlush?: boolean }) {
    this.manualFlush = options?.manualFlush ?? false;
    this.handler = createDiffWorkerHandler((response) => {
      const deliver = () => {
        if (this.terminated) return;
        this.onmessage?.({ data: response });
      };
      if (this.manualFlush) {
        this.pendingDeliveries.push(deliver);
      } else {
        queueMicrotask(deliver);
      }
    });
  }

  postMessage(message: DiffWorkerRequest, transfer?: Transferable[]): void {
    if (this.terminated) return;
    this.postedMessages.push({ message, transfer });
    this.handler(message);
  }

  terminate(): void {
    this.terminated = true;
    this.pendingDeliveries.length = 0;
  }

  flushNext(): boolean {
    const next = this.pendingDeliveries.shift();
    if (!next) return false;
    next();
    return true;
  }

  flushAll(): void {
    while (this.flushNext()) {
      // drain
    }
  }

  emitRawResponse(response: DiffWorkerResponse): void {
    if (this.terminated) return;
    this.onmessage?.({ data: response });
  }
}

describe('diffWorkerProtocol (createDiffWorkerHandler)', () => {
  it('computes diff matching synchronous engine and marks output buffer transferable', () => {
    const responses: Array<{ response: DiffWorkerResponse; transfer?: Transferable[] }> = [];
    const handle = createDiffWorkerHandler((response, transfer) => {
      responses.push({ response, transfer });
    });

    const left = makeShiftedSquareBuffer(16, 16, 2, 2, 4);
    const right = makeShiftedSquareBuffer(16, 16, 3, 2, 4);
    const options = {
      thresholdPercent: 2,
      amplificationPercent: 200,
      opacityPercent: 100,
      mode: 'heatmap' as const,
      channel: 'all' as const,
      sampleRadiusPx: 1,
    };

    handle({
      type: 'setBuffers',
      pairId: 1,
      left: toTransferable(left),
      right: toTransferable(right),
    });

    handle({
      type: 'computeDiff',
      requestId: 10,
      channelKey: 'diff',
      pairId: 1,
      options,
    });

    expect(responses).toHaveLength(1);
    const { response, transfer } = responses[0];
    expect(response.type).toBe('diffResult');
    if (response.type !== 'diffResult') throw new Error('Expected diffResult');

    const expected = computePixelDiff(left, right, options);
    expect(response.requestId).toBe(10);
    expect(response.width).toBe(expected.width);
    expect(response.height).toBe(expected.height);
    expect(response.stats).toEqual(expected.stats);
    expect(new Uint8ClampedArray(response.buffer)).toEqual(expected.data);
    expect(transfer).toEqual([response.buffer]);
  });

  it('computes directional invert diff and sample regions matching synchronous engine', () => {
    const responses: Array<{ response: DiffWorkerResponse; transfer?: Transferable[] }> = [];
    const handle = createDiffWorkerHandler((response, transfer) => {
      responses.push({ response, transfer });
    });

    const left = makeShiftedSquareBuffer(48, 48, 4, 4, 8);
    const right = makeShiftedSquareBuffer(48, 48, 30, 30, 8);

    handle({
      type: 'setBuffers',
      pairId: 7,
      left: toTransferable(left),
      right: toTransferable(right),
    });

    handle({
      type: 'computeInvertDiff',
      requestId: 11,
      channelKey: 'invert',
      pairId: 7,
      thresholdPercent: 3,
      amplificationPercent: 180,
      channel: 'luma',
    });

    handle({
      type: 'extractSampleRegions',
      requestId: 12,
      channelKey: 'regions',
      pairId: 7,
      thresholdPercent: 5,
      maxRegions: 12,
    });

    expect(responses).toHaveLength(2);

    const invertRes = responses[0].response;
    expect(invertRes.type).toBe('diffResult');
    if (invertRes.type !== 'diffResult') throw new Error('Expected diffResult');
    const expectedInvert = computeDirectionalInvertDiff(left, right, 3, 180, 'luma');
    expect(invertRes.stats).toEqual(expectedInvert.stats);
    expect(new Uint8ClampedArray(invertRes.buffer)).toEqual(expectedInvert.data);
    expect(responses[0].transfer).toEqual([invertRes.buffer]);

    const regionRes = responses[1].response;
    expect(regionRes.type).toBe('regionsResult');
    if (regionRes.type !== 'regionsResult') throw new Error('Expected regionsResult');
    expect(regionRes.regions).toEqual(extractDiffSampleRegions(left, right, 5, 12));
  });

  it('handles empty (0x0) and mismatched-dimension buffers cleanly', () => {
    const responses: DiffWorkerResponse[] = [];
    const handle = createDiffWorkerHandler((response) => {
      responses.push(response);
    });

    const empty = makeSolidBuffer(0, 0, [0, 0, 0, 0]);
    handle({
      type: 'computeDiff',
      requestId: 1,
      channelKey: 'diff',
      pairId: 1,
      left: toTransferable(empty),
      right: toTransferable(empty),
      options: {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        sampleRadiusPx: 1,
      },
    });

    const small = makeSolidBuffer(2, 2, [0, 0, 0, 255]);
    const big = makeSolidBuffer(4, 3, [255, 255, 255, 255]);
    handle({
      type: 'computeDiff',
      requestId: 2,
      channelKey: 'diff',
      pairId: 2,
      left: toTransferable(small),
      right: toTransferable(big),
      options: {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'rgb',
        sampleRadiusPx: 1,
      },
    });

    expect(responses).toHaveLength(2);
    expect(responses[0].type).toBe('diffResult');
    if (responses[0].type === 'diffResult') {
      expect(responses[0].width).toBe(0);
      expect(responses[0].height).toBe(0);
      expect(responses[0].stats.totalPixels).toBe(0);
    }

    expect(responses[1].type).toBe('diffResult');
    if (responses[1].type === 'diffResult') {
      expect(responses[1].width).toBe(4);
      expect(responses[1].height).toBe(3);
      expect(responses[1].stats.changedPixels).toBe(12);
    }
  });

  it('returns error response when pairId buffers are missing', () => {
    const responses: DiffWorkerResponse[] = [];
    const handle = createDiffWorkerHandler((response) => {
      responses.push(response);
    });

    handle({
      type: 'computeDiff',
      requestId: 99,
      channelKey: 'diff',
      pairId: 404,
      options: {
        thresholdPercent: 4,
        amplificationPercent: 200,
        opacityPercent: 100,
        mode: 'heatmap',
        sampleRadiusPx: 1,
      },
    });

    expect(responses).toEqual([
      {
        type: 'error',
        requestId: 99,
        channelKey: 'diff',
        message: 'Buffers for pair 404 are not loaded in worker.',
      },
    ]);
  });

  it('acknowledges cancel request and skips computation for cancelled requestId', () => {
    const responses: DiffWorkerResponse[] = [];
    const handle = createDiffWorkerHandler((response) => {
      responses.push(response);
    });

    const left = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const right = makeSolidBuffer(4, 4, [255, 255, 255, 255]);
    handle({
      type: 'setBuffers',
      pairId: 1,
      left: toTransferable(left),
      right: toTransferable(right),
    });

    handle({ type: 'cancel', requestId: 55, channelKey: 'diff' });
    handle({
      type: 'computeDiff',
      requestId: 55,
      channelKey: 'diff',
      pairId: 1,
      options: {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        sampleRadiusPx: 1,
      },
    });

    expect(responses).toEqual([{ type: 'cancelled', requestId: 55, channelKey: 'diff' }]);
  });
});

describe('DiffWorkerClient', () => {
  it('preserves main-thread PixelBuffers (non-detached) while transferring cloned inputs and zero-copy outputs', async () => {
    const transport = new FakeWorkerTransport();
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeShiftedSquareBuffer(8, 8, 1, 1, 3);
    const right = makeShiftedSquareBuffer(8, 8, 2, 1, 3);
    const leftSnapshot = new Uint8ClampedArray(left.data);
    const rightSnapshot = new Uint8ClampedArray(right.data);

    const result = await client.computePixelDiff(left, right, {
      thresholdPercent: 4,
      amplificationPercent: 200,
      opacityPercent: 100,
      mode: 'heatmap',
      channel: 'all',
      sampleRadiusPx: 1,
    });

    // Main-thread buffers must remain intact for MagnifierLoupe and pixel sampling
    expect(left.data.buffer.byteLength).toBe(8 * 8 * 4);
    expect(right.data.buffer.byteLength).toBe(8 * 8 * 4);
    expect(left.data).toEqual(leftSnapshot);
    expect(right.data).toEqual(rightSnapshot);

    // Worker received setBuffers with 2 transferable ArrayBuffers + computeDiff
    const setMsg = transport.postedMessages.find((m) => m.message.type === 'setBuffers');
    expect(setMsg).toBeDefined();
    expect(setMsg?.transfer).toHaveLength(2);
    expect(setMsg?.transfer?.[0]).not.toBe(left.data.buffer);
    expect(setMsg?.transfer?.[1]).not.toBe(right.data.buffer);

    const expected = computePixelDiff(left, right, {
      thresholdPercent: 4,
      amplificationPercent: 200,
      opacityPercent: 100,
      mode: 'heatmap',
      channel: 'all',
      sampleRadiusPx: 1,
    });
    expect(result.stats).toEqual(expected.stats);
    expect(result.data).toEqual(expected.data);

    client.dispose();
  });

  it('caches unchanged buffer pair across rapid slider drags and re-syncs when buffers change', async () => {
    const transport = new FakeWorkerTransport();
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeSolidBuffer(8, 8, [10, 20, 30, 255]);
    const right = makeSolidBuffer(8, 8, [30, 40, 50, 255]);

    await client.computePixelDiff(left, right, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'heatmap',
      sampleRadiusPx: 1,
    });
    await client.computeDirectionalInvertDiff(left, right, 2, 150, 'all');
    await client.extractDiffSampleRegions(left, right, 4, 10);

    expect(transport.postedMessages.filter((m) => m.message.type === 'setBuffers')).toHaveLength(1);

    // Swap or replace right image -> triggers a second setBuffers
    const right2 = makeSolidBuffer(8, 8, [80, 90, 100, 255]);
    await client.computePixelDiff(left, right2, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });

    expect(transport.postedMessages.filter((m) => m.message.type === 'setBuffers')).toHaveLength(2);
    client.dispose();
  });

  it('coalesces rapid slider requests per channel, cancels superseded promises, and skips intermediate worker work', async () => {
    const transport = new FakeWorkerTransport({ manualFlush: true });
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeSolidBuffer(8, 8, [0, 0, 0, 255]);
    const right = makeSolidBuffer(8, 8, [100, 100, 100, 255]);

    const p1 = client.computePixelDiff(left, right, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const p2 = client.computePixelDiff(left, right, {
      thresholdPercent: 2,
      amplificationPercent: 150,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const p3 = client.computePixelDiff(left, right, {
      thresholdPercent: 3,
      amplificationPercent: 200,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const p4 = client.computePixelDiff(left, right, {
      thresholdPercent: 5,
      amplificationPercent: 300,
      opacityPercent: 100,
      mode: 'rgb',
      sampleRadiusPx: 1,
    });

    // Superseded requests reject immediately with DiffCancelledError
    await expect(p1).rejects.toSatisfy(isDiffCancelledError);
    await expect(p2).rejects.toSatisfy(isDiffCancelledError);
    await expect(p3).rejects.toSatisfy(isDiffCancelledError);

    // Only p1 was sent while busy; p2 & p3 were coalesced before reaching worker
    const computeMessagesBeforeFlush = transport.postedMessages.filter(
      (m) => m.message.type === 'computeDiff',
    );
    expect(computeMessagesBeforeFlush).toHaveLength(1);

    // Finish p1 -> client dispatches p4 (the latest)
    transport.flushNext();
    await Promise.resolve();

    const computeMessagesAfterFlush = transport.postedMessages.filter(
      (m) => m.message.type === 'computeDiff',
    );
    expect(computeMessagesAfterFlush).toHaveLength(2);
    const lastSent = computeMessagesAfterFlush[1].message;
    expect(lastSent.type).toBe('computeDiff');
    if (lastSent.type === 'computeDiff') {
      expect(lastSent.options.thresholdPercent).toBe(5);
      expect(lastSent.options.mode).toBe('rgb');
    }

    transport.flushAll();
    const res4 = await p4;
    expect(res4.data[0]).toBe(255); // (100 - 0) * 3 clamped to 255 in rgb mode

    client.dispose();
  });

  it('keeps diff, invert, and regions channels independent and ignores stale out-of-order responses', async () => {
    const transport = new FakeWorkerTransport({ manualFlush: true });
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeShiftedSquareBuffer(24, 24, 2, 2, 6);
    const right = makeShiftedSquareBuffer(24, 24, 12, 12, 6);

    const pDiff = client.computePixelDiff(left, right, {
      thresholdPercent: 2,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'heatmap',
      sampleRadiusPx: 1,
    });
    const pInvert = client.computeDirectionalInvertDiff(left, right, 2, 200, 'all');
    const pRegions = client.extractDiffSampleRegions(left, right, 5, 12);

    // Emit a forged stale response ID that does not match any active request
    transport.emitRawResponse({
      type: 'diffResult',
      requestId: 999999,
      channelKey: 'diff',
      width: 1,
      height: 1,
      buffer: new Uint8ClampedArray(4).buffer,
      stats: {
        totalPixels: 1,
        changedPixels: 0,
        changedPercent: 0,
        meanDeltaPercent: 0,
        maxDeltaPercent: 0,
        ssim: 1,
      },
    });

    transport.flushAll();

    const [diffRes, invertRes, regionsRes] = await Promise.all([pDiff, pInvert, pRegions]);
    expect(diffRes.width).toBe(24);
    expect(invertRes.width).toBe(24);
    expect(regionsRes.length).toBeGreaterThan(0);

    client.dispose();
  });

  it('supports AbortSignal and terminates cleanly on dispose()', async () => {
    const transport = new FakeWorkerTransport({ manualFlush: true });
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const right = makeSolidBuffer(4, 4, [50, 50, 50, 255]);

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      client.computePixelDiff(
        left,
        right,
        {
          thresholdPercent: 1,
          amplificationPercent: 100,
          opacityPercent: 100,
          mode: 'mask',
          sampleRadiusPx: 1,
        },
        { signal: preAborted.signal },
      ),
    ).rejects.toBeInstanceOf(DiffCancelledError);
    expect(transport.postedMessages).toHaveLength(0);

    const controller = new AbortController();
    const inFlight = client.computePixelDiff(
      left,
      right,
      {
        thresholdPercent: 1,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        sampleRadiusPx: 1,
      },
      { signal: controller.signal },
    );

    controller.abort();
    await expect(inFlight).rejects.toSatisfy(isDiffCancelledError);
    expect(transport.postedMessages.some((m) => m.message.type === 'cancel')).toBe(true);

    // Pending request rejected on dispose()
    const pendingBeforeDispose = client.computeDirectionalInvertDiff(left, right, 1, 200, 'all');
    client.dispose();
    await expect(pendingBeforeDispose).rejects.toSatisfy(isDiffCancelledError);
    expect(transport.terminated).toBe(true);

    // Calling after dispose rejects cleanly
    await expect(client.extractDiffSampleRegions(left, right, 5, 10)).rejects.toSatisfy(
      isDiffCancelledError,
    );
  });

  it('falls back synchronously when Web Worker is unavailable in the environment', async () => {
    const client = new DiffWorkerClient({
      workerFactory: () => {
        throw new Error('Worker unsupported in test');
      },
    });

    const left = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const right = makeSolidBuffer(4, 4, [255, 255, 255, 255]);

    const diff = await client.computePixelDiff(left, right, {
      thresholdPercent: 0,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const invert = await client.computeDirectionalInvertDiff(left, right, 0, 100, 'all');
    const regions = await client.extractDiffSampleRegions(left, right, 5, 10);

    expect(diff.stats.changedPixels).toBe(16);
    expect(invert.stats.changedPixels).toBe(16);
    expect(regions.length).toBeGreaterThan(0);

    client.dispose();
  });

  it('offloads subjectMask diffing and histogram/waveform computation via worker without detaching buffers', async () => {
    const transport = new FakeWorkerTransport();
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeSolidBuffer(8, 8, [10, 20, 30, 255]);
    const right = makeSolidBuffer(8, 8, [10, 20, 30, 255]);
    // Background pixel (0,0) changed, subject center (4,4) unchanged
    right.data[0] = 250;
    const maskData = new Uint8Array(64);
    maskData[4 * 8 + 4] = 1;
    maskData[4 * 8 + 5] = 1;
    const subjectMask = { width: 8, height: 8, data: maskData };

    const maskedDiff = await client.computePixelDiff(left, right, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      metric: 'cielab',
      subjectMask,
      sampleRadiusPx: 1,
    });

    expect(maskedDiff.stats.totalPixels).toBe(2);
    expect(maskedDiff.stats.changedPixels).toBe(0);
    expect(maskedDiff.stats.ssim).toBeCloseTo(1, 5);
    expect(subjectMask.data.buffer.byteLength).toBe(64);

    const hist = await client.computeHistograms(left, right, subjectMask);
    expect(hist.left?.pixelCount).toBe(2);
    expect(hist.right?.pixelCount).toBe(2);
    expect(hist.waveform?.columns).toBe(64);

    client.dispose();
  });

  it('recovers cleanly via synchronous fallback after worker onerror crash and clears handlers', async () => {
    const transport = new FakeWorkerTransport({ manualFlush: true });
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const left = makeSolidBuffer(4, 4, [10, 20, 30, 255]);
    const right = makeSolidBuffer(4, 4, [200, 210, 220, 255]);

    const p1 = client.computePixelDiff(left, right, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const p2 = client.computePixelDiff(left, right, {
      thresholdPercent: 2,
      amplificationPercent: 150,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });

    transport.onerror?.({ message: 'Simulated worker OOM' });

    await expect(p1).rejects.toSatisfy(isDiffCancelledError);
    await expect(p2).rejects.toThrow('Simulated worker OOM');
    expect(transport.terminated).toBe(true);
    expect(transport.onmessage).toBeNull();
    expect(transport.onerror).toBeNull();

    // Subsequent call recovers seamlessly via synchronous fallback without hanging
    const recovered = await client.computePixelDiff(left, right, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    expect(recovered.stats.changedPixels).toBe(16);

    client.dispose();
  });

  it('preserves per-task buffers when another channel switches pair buffers before a queued task flushes', async () => {
    const transport = new FakeWorkerTransport({ manualFlush: true });
    const client = new DiffWorkerClient({ workerFactory: () => transport });

    const leftA = makeSolidBuffer(4, 4, [0, 0, 0, 255]);
    const rightA = makeSolidBuffer(4, 4, [255, 255, 255, 255]); // 16 changed pixels
    const leftB = makeSolidBuffer(4, 4, [50, 50, 50, 255]);
    const rightB = makeSolidBuffer(4, 4, [50, 50, 50, 255]); // 0 changed pixels

    // Start in-flight diff on pair A, then queue a newer diff also on pair A
    const p1 = client.computePixelDiff(leftA, rightA, {
      thresholdPercent: 1,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });
    const p2Queued = client.computePixelDiff(leftA, rightA, {
      thresholdPercent: 5,
      amplificationPercent: 100,
      opacityPercent: 100,
      mode: 'mask',
      sampleRadiusPx: 1,
    });

    // While p1 is still in flight, histogram channel switches worker buffers to pair B
    const pHistB = client.computeHistograms(leftB, rightB);

    await expect(p1).rejects.toSatisfy(isDiffCancelledError);

    transport.flushAll();
    const [diffA, histB] = await Promise.all([p2Queued, pHistB]);
    expect(diffA.stats.changedPixels).toBe(16);
    expect(histB.left?.r[50]).toBe(16);

    client.dispose();
  });

  it('handles detached transferable input ArrayBuffers in setBuffers without crashing worker handler', () => {
    const responses: DiffWorkerResponse[] = [];
    const handle = createDiffWorkerHandler((response) => {
      responses.push(response);
    });

    const buf = new Uint8ClampedArray(16).buffer;
    // Detach ArrayBuffer via structuredClone transfer
    structuredClone(buf, { transfer: [buf] });
    expect(buf.byteLength).toBe(0);

    expect(() =>
      handle({
        type: 'setBuffers',
        pairId: 1,
        left: { width: 2, height: 2, buffer: buf },
        right: { width: 2, height: 2, buffer: new Uint8ClampedArray(16).buffer },
      }),
    ).not.toThrow();

    handle({
      type: 'computeDiff',
      requestId: 1,
      channelKey: 'diff',
      pairId: 1,
      options: {
        thresholdPercent: 0,
        amplificationPercent: 100,
        opacityPercent: 100,
        mode: 'mask',
        sampleRadiusPx: 1,
      },
    });

    expect(responses).toHaveLength(1);
    expect(responses[0].type).toBe('error');
  });
});
