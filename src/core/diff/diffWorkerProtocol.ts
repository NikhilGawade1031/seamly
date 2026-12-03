import type {
  DiffChannelFilter,
  DiffComputationOptions,
  DiffSampleRegion,
  DiffSummaryStats,
  SubjectMaskBuffer,
} from '../types';
import {
  computeChannelHistogram,
  computeWaveformScope,
  type ChannelHistogram,
  type HistogramComparison,
  type WaveformScopeData,
} from './histogramEngine';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  extractDiffSampleRegions,
  type PixelBuffer,
} from './pixelDiffEngine';

export type DiffRequestChannel = 'diff' | 'invert' | 'regions' | 'histogram';

export interface TransferablePixelBuffer {
  width: number;
  height: number;
  buffer: ArrayBuffer;
}

export interface TransferableChannelHistogram {
  rBuffer: ArrayBuffer;
  gBuffer: ArrayBuffer;
  bBuffer: ArrayBuffer;
  lumaBuffer: ArrayBuffer;
  maxCount: number;
  pixelCount: number;
}

export interface TransferableWaveformScope {
  columns: number;
  rows: number;
  leftLumaBuffer: ArrayBuffer;
  rightLumaBuffer: ArrayBuffer;
  maxBin: number;
}

export type WorkerDiffOptions = Omit<DiffComputationOptions, 'subjectMask'>;

export type DiffWorkerRequest =
  | {
      type: 'setBuffers';
      pairId: number;
      left: TransferablePixelBuffer | null;
      right: TransferablePixelBuffer | null;
      subjectMask?: TransferablePixelBuffer | null;
    }
  | {
      type: 'computeDiff';
      requestId: number;
      channelKey: 'diff';
      pairId: number;
      options: WorkerDiffOptions;
      useSubjectMask?: boolean;
      left?: TransferablePixelBuffer;
      right?: TransferablePixelBuffer;
      subjectMask?: TransferablePixelBuffer | null;
    }
  | {
      type: 'computeInvertDiff';
      requestId: number;
      channelKey: 'invert';
      pairId: number;
      thresholdPercent: number;
      amplificationPercent: number;
      channel: DiffChannelFilter;
      useSubjectMask?: boolean;
      left?: TransferablePixelBuffer;
      right?: TransferablePixelBuffer;
      subjectMask?: TransferablePixelBuffer | null;
    }
  | {
      type: 'extractSampleRegions';
      requestId: number;
      channelKey: 'regions';
      pairId: number;
      thresholdPercent: number;
      maxRegions: number;
      left?: TransferablePixelBuffer;
      right?: TransferablePixelBuffer;
    }
  | {
      type: 'computeHistograms';
      requestId: number;
      channelKey: 'histogram';
      pairId: number;
      useSubjectMask?: boolean;
      columns?: number;
      rows?: number;
    }
  | {
      type: 'cancel';
      requestId: number;
      channelKey?: DiffRequestChannel;
    };

export type DiffWorkerResponse =
  | {
      type: 'diffResult';
      requestId: number;
      channelKey: 'diff' | 'invert';
      width: number;
      height: number;
      buffer: ArrayBuffer;
      stats: DiffSummaryStats;
    }
  | {
      type: 'regionsResult';
      requestId: number;
      channelKey: 'regions';
      regions: DiffSampleRegion[];
    }
  | {
      type: 'histogramResult';
      requestId: number;
      channelKey: 'histogram';
      left: TransferableChannelHistogram | null;
      right: TransferableChannelHistogram | null;
      waveform: TransferableWaveformScope | null;
    }
  | {
      type: 'cancelled';
      requestId: number;
      channelKey?: DiffRequestChannel;
    }
  | {
      type: 'error';
      requestId: number;
      channelKey?: DiffRequestChannel;
      message: string;
    };

/**
 * Error thrown when an in-flight or queued diff request is superseded or aborted.
 */
export class DiffCancelledError extends Error {
  constructor(message = 'Diff computation cancelled') {
    super(message);
    this.name = 'DiffCancelledError';
  }
}

export function isDiffCancelledError(error: unknown): boolean {
  return (
    error instanceof DiffCancelledError ||
    (error instanceof Error && error.name === 'DiffCancelledError')
  );
}

function fromTransferable(payload: TransferablePixelBuffer | null | undefined): PixelBuffer | null {
  if (!payload) return null;
  return {
    width: payload.width,
    height: payload.height,
    data: new Uint8ClampedArray(payload.buffer),
  };
}

function fromTransferableMask(
  payload: TransferablePixelBuffer | null | undefined,
): SubjectMaskBuffer | null {
  if (!payload) return null;
  return {
    width: payload.width,
    height: payload.height,
    data: new Uint8Array(payload.buffer),
  };
}

function toTransferableHistogram(
  hist: ChannelHistogram | null,
  transfers: Transferable[],
): TransferableChannelHistogram | null {
  if (!hist) return null;
  const rBuffer = hist.r.buffer as ArrayBuffer;
  const gBuffer = hist.g.buffer as ArrayBuffer;
  const bBuffer = hist.b.buffer as ArrayBuffer;
  const lumaBuffer = hist.luma.buffer as ArrayBuffer;
  transfers.push(rBuffer, gBuffer, bBuffer, lumaBuffer);
  return {
    rBuffer,
    gBuffer,
    bBuffer,
    lumaBuffer,
    maxCount: hist.maxCount,
    pixelCount: hist.pixelCount,
  };
}

function toTransferableWaveform(
  scope: WaveformScopeData | null,
  transfers: Transferable[],
): TransferableWaveformScope | null {
  if (!scope) return null;
  const leftLumaBuffer = scope.leftLuma.buffer as ArrayBuffer;
  const rightLumaBuffer = scope.rightLuma.buffer as ArrayBuffer;
  transfers.push(leftLumaBuffer, rightLumaBuffer);
  return {
    columns: scope.columns,
    rows: scope.rows,
    leftLumaBuffer,
    rightLumaBuffer,
    maxBin: scope.maxBin,
  };
}

export function hydrateHistogramComparison(
  left: TransferableChannelHistogram | null,
  right: TransferableChannelHistogram | null,
  waveform: TransferableWaveformScope | null,
): HistogramComparison {
  const hydrateHist = (item: TransferableChannelHistogram | null): ChannelHistogram | null =>
    item
      ? {
          r: new Uint32Array(item.rBuffer),
          g: new Uint32Array(item.gBuffer),
          b: new Uint32Array(item.bBuffer),
          luma: new Uint32Array(item.lumaBuffer),
          maxCount: item.maxCount,
          pixelCount: item.pixelCount,
        }
      : null;

  return {
    left: hydrateHist(left),
    right: hydrateHist(right),
    waveform: waveform
      ? {
          columns: waveform.columns,
          rows: waveform.rows,
          leftLuma: new Uint16Array(waveform.leftLumaBuffer),
          rightLuma: new Uint16Array(waveform.rightLumaBuffer),
          maxBin: waveform.maxBin,
        }
      : null,
  };
}

/**
 * Pure worker message handler decoupled from global DedicatedWorkerGlobalScope
 * so the protocol, caching, cancellation, and transferable buffers can be tested deterministically.
 */
export function createDiffWorkerHandler(
  postResponse: (response: DiffWorkerResponse, transfer?: Transferable[]) => void,
): (request: DiffWorkerRequest) => void {
  let cachedPairId: number | null = null;
  let cachedLeft: PixelBuffer | null = null;
  let cachedRight: PixelBuffer | null = null;
  let cachedSubjectMask: SubjectMaskBuffer | null = null;
  const cancelledIds = new Set<number>();

  const resolveBuffers = (request: {
    pairId: number;
    left?: TransferablePixelBuffer;
    right?: TransferablePixelBuffer;
    subjectMask?: TransferablePixelBuffer | null;
    useSubjectMask?: boolean;
  }): {
    left: PixelBuffer;
    right: PixelBuffer;
    subjectMask: SubjectMaskBuffer | null;
  } | null => {
    const inlineLeft = fromTransferable(request.left);
    const inlineRight = fromTransferable(request.right);
    const inlineMask = fromTransferableMask(request.subjectMask);
    if (inlineLeft && inlineRight) {
      return {
        left: inlineLeft,
        right: inlineRight,
        subjectMask: inlineMask ?? (request.useSubjectMask ? cachedSubjectMask : null),
      };
    }
    if (cachedPairId === request.pairId && cachedLeft && cachedRight) {
      return {
        left: cachedLeft,
        right: cachedRight,
        subjectMask: inlineMask ?? (request.useSubjectMask ? cachedSubjectMask : null),
      };
    }
    return null;
  };

  return (request: DiffWorkerRequest): void => {
    if (request.type === 'setBuffers') {
      cachedPairId = request.pairId;
      cachedLeft = fromTransferable(request.left);
      cachedRight = fromTransferable(request.right);
      cachedSubjectMask = fromTransferableMask(request.subjectMask);
      return;
    }

    if (request.type === 'cancel') {
      cancelledIds.add(request.requestId);
      if (cancelledIds.size > 512) {
        const oldest = cancelledIds.values().next().value;
        if (oldest !== undefined) cancelledIds.delete(oldest);
      }
      return;
    }

    if (cancelledIds.has(request.requestId)) {
      cancelledIds.delete(request.requestId);
      postResponse({
        type: 'cancelled',
        requestId: request.requestId,
        channelKey: request.channelKey,
      });
      return;
    }

    const buffers = resolveBuffers(request);
    if (!buffers) {
      postResponse({
        type: 'error',
        requestId: request.requestId,
        channelKey: request.channelKey,
        message: `Buffers for pair ${request.pairId} are not loaded in worker.`,
      });
      return;
    }

    try {
      switch (request.type) {
        case 'computeDiff': {
          const result = computePixelDiff(buffers.left, buffers.right, {
            ...request.options,
            subjectMask: buffers.subjectMask,
          });
          const buffer = result.data.buffer as ArrayBuffer;
          postResponse(
            {
              type: 'diffResult',
              requestId: request.requestId,
              channelKey: 'diff',
              width: result.width,
              height: result.height,
              buffer,
              stats: result.stats,
            },
            [buffer],
          );
          break;
        }
        case 'computeInvertDiff': {
          const result = computeDirectionalInvertDiff(
            buffers.left,
            buffers.right,
            request.thresholdPercent,
            request.amplificationPercent,
            request.channel,
            buffers.subjectMask,
          );
          const buffer = result.data.buffer as ArrayBuffer;
          postResponse(
            {
              type: 'diffResult',
              requestId: request.requestId,
              channelKey: 'invert',
              width: result.width,
              height: result.height,
              buffer,
              stats: result.stats,
            },
            [buffer],
          );
          break;
        }
        case 'extractSampleRegions': {
          const regions = extractDiffSampleRegions(
            buffers.left,
            buffers.right,
            request.thresholdPercent,
            request.maxRegions,
          );
          postResponse({
            type: 'regionsResult',
            requestId: request.requestId,
            channelKey: 'regions',
            regions,
          });
          break;
        }
        case 'computeHistograms': {
          const leftHist = computeChannelHistogram(buffers.left, buffers.subjectMask);
          const rightHist = computeChannelHistogram(buffers.right, buffers.subjectMask);
          const scope = computeWaveformScope(
            buffers.left,
            buffers.right,
            request.columns,
            request.rows,
            buffers.subjectMask,
          );
          const transfers: Transferable[] = [];
          const leftPayload = toTransferableHistogram(leftHist, transfers);
          const rightPayload = toTransferableHistogram(rightHist, transfers);
          const waveformPayload = toTransferableWaveform(scope, transfers);
          postResponse(
            {
              type: 'histogramResult',
              requestId: request.requestId,
              channelKey: 'histogram',
              left: leftPayload,
              right: rightPayload,
              waveform: waveformPayload,
            },
            transfers,
          );
          break;
        }
      }
    } catch (error) {
      postResponse({
        type: 'error',
        requestId: request.requestId,
        channelKey: request.channelKey,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
}
