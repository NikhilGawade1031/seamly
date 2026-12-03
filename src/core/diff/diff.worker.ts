import {
  createDiffWorkerHandler,
  type DiffWorkerRequest,
  type DiffWorkerResponse,
} from './diffWorkerProtocol';

interface DedicatedWorkerScopeLike {
  onmessage: ((event: MessageEvent<DiffWorkerRequest>) => void) | null;
  postMessage(message: DiffWorkerResponse, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as DedicatedWorkerScopeLike;

const handleRequest = createDiffWorkerHandler((response, transfer) => {
  workerScope.postMessage(response, transfer ?? []);
});

workerScope.onmessage = (event: MessageEvent<DiffWorkerRequest>) => {
  handleRequest(event.data);
};
