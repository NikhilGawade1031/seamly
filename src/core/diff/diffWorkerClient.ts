import type {
  DiffChannelFilter,
  DiffComputationOptions,
  DiffSampleRegion,
  SubjectMaskBuffer,
} from '../types';
import {
  computeChannelHistogram,
  computeWaveformScope,
  type HistogramComparison,
} from './histogramEngine';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  extractDiffSampleRegions,
  type ComputedDiffBuffer,
  type PixelBuffer,
} from './pixelDiffEngine';
import {
  DiffCancelledError,
  hydrateHistogramComparison,
  type DiffRequestChannel,
  type DiffWorkerRequest,
  type DiffWorkerResponse,
  type TransferablePixelBuffer,
} from './diffWorkerProtocol';

export interface WorkerLike {
  onmessage: ((event: { data: DiffWorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  postMessage(message: DiffWorkerRequest, transfer?: Transferable[]): void;
  terminate(): void;
}

export interface DiffRequestOptions {
  signal?: AbortSignal;
}

export interface DiffWorkerClientOptions {
  workerFactory?: () => WorkerLike;
}

interface PendingTask<T> {
  requestId: number;
  channelKey: DiffRequestChannel;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  signalCleanup?: () => void;
  buildMessage: (pairId: number) => DiffWorkerRequest;
  runSync: () => T;
}

function cloneBufferForTransfer(buffer: {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}): {
  payload: TransferablePixelBuffer;
  transfer: ArrayBuffer;
} {
  const copy = new Uint8Array(buffer.data.length);
  copy.set(buffer.data);
  const raw = copy.buffer as ArrayBuffer;
  return {
    payload: {
      width: buffer.width,
      height: buffer.height,
      buffer: raw,
    },
    transfer: raw,
  };
}

function createDefaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') {
    return null;
  }
  return new Worker(new URL('./diff.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

/**
 * Main-thread client for the Seamly diff Web Worker.
 *
 * Key guarantees:
 * - Clones input PixelBuffers and optional SubjectMaskBuffer once per reference tuple
 *   and transfers the copies so main-thread buffers remain non-detached.
 * - Receives zero-copy transferable ArrayBuffers back from the worker.
 * - Coalesces rapid slider drags per channel (1 active + 1 latest queued), immediately
 *   cancelling superseded intermediate requests to sustain 60fps on 4K/8K images.
 * - Falls back cleanly to synchronous execution when Web Workers are unavailable.
 */
export class DiffWorkerClient {
  private worker: WorkerLike | null = null;
  private workerAttempted = false;
  private disposed = false;
  private nextRequestId = 1;
  private nextPairId = 1;
  private syncedPairId: number | null = null;
  private syncedLeftRef: PixelBuffer | null = null;
  private syncedRightRef: PixelBuffer | null = null;
  private syncedMaskRef: SubjectMaskBuffer | null = null;

  private readonly workerFactory?: () => WorkerLike;
  private readonly inFlightByChannel = new Map<DiffRequestChannel, PendingTask<unknown>>();
  private readonly queuedByChannel = new Map<DiffRequestChannel, PendingTask<unknown>>();

  constructor(options: DiffWorkerClientOptions = {}) {
    this.workerFactory = options.workerFactory;
  }

  private ensureWorker(): WorkerLike | null {
    if (this.disposed) return null;
    if (this.worker) return this.worker;
    if (this.workerAttempted) return null;

    this.workerAttempted = true;
    try {
      const created = this.workerFactory ? this.workerFactory() : createDefaultWorker();
      if (!created) return null;

      created.onmessage = (event) => {
        this.handleWorkerMessage(event.data);
      };
      created.onerror = (event) => {
        const message = event.message || 'Diff worker encountered a runtime error.';
        this.rejectAllTasks(new Error(message));
        created.terminate();
        this.worker = null;
      };
      this.worker = created;
      return created;
    } catch {
      this.worker = null;
      return null;
    }
  }

  private syncPairIfNeeded(
    worker: WorkerLike,
    left: PixelBuffer,
    right: PixelBuffer,
    subjectMask: SubjectMaskBuffer | null = null,
  ): number {
    const maskChanged = subjectMask !== null && this.syncedMaskRef !== subjectMask;
    if (
      this.syncedPairId !== null &&
      this.syncedLeftRef === left &&
      this.syncedRightRef === right &&
      !maskChanged
    ) {
      return this.syncedPairId;
    }

    const pairId = this.nextPairId++;
    const leftCloned = cloneBufferForTransfer(left);
    const rightCloned = cloneBufferForTransfer(right);
    const transfers: Transferable[] = [leftCloned.transfer, rightCloned.transfer];

    const effectiveMask = subjectMask ?? (this.syncedLeftRef === left && this.syncedRightRef === right ? this.syncedMaskRef : null);
    let maskPayload: TransferablePixelBuffer | null = null;
    if (effectiveMask) {
      const clonedMask = cloneBufferForTransfer(effectiveMask);
      maskPayload = clonedMask.payload;
      transfers.push(clonedMask.transfer);
    }

    this.syncedPairId = pairId;
    this.syncedLeftRef = left;
    this.syncedRightRef = right;
    this.syncedMaskRef = effectiveMask;

    worker.postMessage(
      {
        type: 'setBuffers',
        pairId,
        left: leftCloned.payload,
        right: rightCloned.payload,
        subjectMask: maskPayload,
      },
      transfers,
    );

    return pairId;
  }

  private handleWorkerMessage(response: DiffWorkerResponse): void {
    const channelKey = response.channelKey;
    if (!channelKey) return;

    const active = this.inFlightByChannel.get(channelKey);
    if (!active || active.requestId !== response.requestId) {
      return;
    }

    this.inFlightByChannel.delete(channelKey);
    active.signalCleanup?.();

    if (response.type === 'cancelled') {
      active.reject(new DiffCancelledError());
    } else if (response.type === 'error') {
      active.reject(new Error(response.message));
    } else if (response.type === 'diffResult') {
      active.resolve({
        width: response.width,
        height: response.height,
        data: new Uint8ClampedArray(response.buffer),
        stats: response.stats,
      } satisfies ComputedDiffBuffer);
    } else if (response.type === 'regionsResult') {
      active.resolve(response.regions);
    } else if (response.type === 'histogramResult') {
      active.resolve(
        hydrateHistogramComparison(response.left, response.right, response.waveform),
      );
    }

    this.flushQueuedForChannel(channelKey);
  }

  private flushQueuedForChannel(channelKey: DiffRequestChannel): void {
    if (this.disposed) return;
    if (this.inFlightByChannel.has(channelKey)) return;

    const next = this.queuedByChannel.get(channelKey);
    if (!next) return;
    this.queuedByChannel.delete(channelKey);

    const worker = this.ensureWorker();
    if (!worker) {
      try {
        const result = next.runSync();
        next.signalCleanup?.();
        next.resolve(result);
      } catch (error) {
        next.signalCleanup?.();
        next.reject(error);
      }
      return;
    }

    this.inFlightByChannel.set(channelKey, next);
    const pairId = this.syncedPairId ?? 0;
    worker.postMessage(next.buildMessage(pairId));
  }

  private cancelTask(task: PendingTask<unknown>, reason: string): void {
    task.signalCleanup?.();
    task.reject(new DiffCancelledError(reason));
  }

  private enqueueTask<T>(
    channelKey: DiffRequestChannel,
    left: PixelBuffer,
    right: PixelBuffer,
    subjectMask: SubjectMaskBuffer | null,
    buildMessage: (requestId: number, pairId: number) => DiffWorkerRequest,
    runSync: () => T,
    requestOptions?: DiffRequestOptions,
  ): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new DiffCancelledError('DiffWorkerClient has been disposed.'));
    }

    if (requestOptions?.signal?.aborted) {
      return Promise.reject(new DiffCancelledError('Diff request aborted.'));
    }

    const requestId = this.nextRequestId++;
    const worker = this.ensureWorker();

    if (!worker) {
      return new Promise<T>((resolve, reject) => {
        try {
          if (requestOptions?.signal?.aborted) {
            reject(new DiffCancelledError('Diff request aborted.'));
            return;
          }
          resolve(runSync());
        } catch (error) {
          reject(error);
        }
      });
    }

    const pairId = this.syncPairIfNeeded(worker, left, right, subjectMask);

    return new Promise<T>((resolve, reject) => {
      const task: PendingTask<T> = {
        requestId,
        channelKey,
        resolve,
        reject,
        buildMessage: (activePairId) => buildMessage(requestId, activePairId),
        runSync,
      };

      if (requestOptions?.signal) {
        const signal = requestOptions.signal;
        const onAbort = () => {
          const queued = this.queuedByChannel.get(channelKey);
          if (queued?.requestId === requestId) {
            this.queuedByChannel.delete(channelKey);
            this.cancelTask(queued, 'Diff request aborted.');
            return;
          }
          const active = this.inFlightByChannel.get(channelKey);
          if (active?.requestId === requestId) {
            this.inFlightByChannel.delete(channelKey);
            this.worker?.postMessage({ type: 'cancel', requestId, channelKey });
            this.cancelTask(active, 'Diff request aborted.');
            this.flushQueuedForChannel(channelKey);
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
        task.signalCleanup = () => signal.removeEventListener('abort', onAbort);
      }

      const prevQueued = this.queuedByChannel.get(channelKey);
      if (prevQueued) {
        this.queuedByChannel.delete(channelKey);
        this.cancelTask(prevQueued, 'Superseded by newer diff request.');
      }

      const active = this.inFlightByChannel.get(channelKey);
      if (active) {
        this.inFlightByChannel.delete(channelKey);
        this.cancelTask(active, 'Superseded by newer diff request.');
        this.queuedByChannel.set(channelKey, task as PendingTask<unknown>);
        this.inFlightByChannel.set(channelKey, {
          ...active,
          resolve: () => undefined,
          reject: () => undefined,
          signalCleanup: undefined,
        });
        this.worker?.postMessage({ type: 'cancel', requestId: active.requestId, channelKey });
        return;
      }

      this.inFlightByChannel.set(channelKey, task as PendingTask<unknown>);
      worker.postMessage(buildMessage(requestId, pairId));
    });
  }

  computePixelDiff(
    left: PixelBuffer,
    right: PixelBuffer,
    options: DiffComputationOptions,
    requestOptions?: DiffRequestOptions,
  ): Promise<ComputedDiffBuffer> {
    const { subjectMask = null, ...workerOptions } = options;
    return this.enqueueTask(
      'diff',
      left,
      right,
      subjectMask,
      (requestId, pairId) => ({
        type: 'computeDiff',
        requestId,
        channelKey: 'diff',
        pairId,
        options: workerOptions,
        useSubjectMask: Boolean(subjectMask),
      }),
      () => computePixelDiff(left, right, options),
      requestOptions,
    );
  }

  computeDirectionalInvertDiff(
    left: PixelBuffer,
    right: PixelBuffer,
    thresholdPercent: number,
    amplificationPercent: number,
    channel: DiffChannelFilter = 'all',
    requestOptions?: DiffRequestOptions,
    subjectMask: SubjectMaskBuffer | null = null,
  ): Promise<ComputedDiffBuffer> {
    return this.enqueueTask(
      'invert',
      left,
      right,
      subjectMask,
      (requestId, pairId) => ({
        type: 'computeInvertDiff',
        requestId,
        channelKey: 'invert',
        pairId,
        thresholdPercent,
        amplificationPercent,
        channel,
        useSubjectMask: Boolean(subjectMask),
      }),
      () =>
        computeDirectionalInvertDiff(
          left,
          right,
          thresholdPercent,
          amplificationPercent,
          channel,
          subjectMask,
        ),
      requestOptions,
    );
  }

  extractDiffSampleRegions(
    left: PixelBuffer,
    right: PixelBuffer,
    thresholdPercent = 6,
    maxRegions = 12,
    requestOptions?: DiffRequestOptions,
  ): Promise<DiffSampleRegion[]> {
    return this.enqueueTask(
      'regions',
      left,
      right,
      null,
      (requestId, pairId) => ({
        type: 'extractSampleRegions',
        requestId,
        channelKey: 'regions',
        pairId,
        thresholdPercent,
        maxRegions,
      }),
      () => extractDiffSampleRegions(left, right, thresholdPercent, maxRegions),
      requestOptions,
    );
  }

  computeHistograms(
    left: PixelBuffer,
    right: PixelBuffer,
    subjectMask: SubjectMaskBuffer | null = null,
    columns = 64,
    rows = 32,
    requestOptions?: DiffRequestOptions,
  ): Promise<HistogramComparison> {
    return this.enqueueTask(
      'histogram',
      left,
      right,
      subjectMask,
      (requestId, pairId) => ({
        type: 'computeHistograms',
        requestId,
        channelKey: 'histogram',
        pairId,
        useSubjectMask: Boolean(subjectMask),
        columns,
        rows,
      }),
      () => ({
        left: computeChannelHistogram(left, subjectMask),
        right: computeChannelHistogram(right, subjectMask),
        waveform: computeWaveformScope(left, right, columns, rows, subjectMask),
      }),
      requestOptions,
    );
  }

  private rejectAllTasks(reason: unknown): void {
    for (const task of this.inFlightByChannel.values()) {
      task.signalCleanup?.();
      task.reject(reason);
    }
    this.inFlightByChannel.clear();

    for (const task of this.queuedByChannel.values()) {
      task.signalCleanup?.();
      task.reject(reason);
    }
    this.queuedByChannel.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rejectAllTasks(new DiffCancelledError('DiffWorkerClient disposed.'));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.syncedPairId = null;
    this.syncedLeftRef = null;
    this.syncedRightRef = null;
    this.syncedMaskRef = null;
  }
}
