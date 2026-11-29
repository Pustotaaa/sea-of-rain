import { generateIsland, islandTransfers } from './island-generator.ts';
type Request = { id: number; cx: number; cz: number; seed: number };
const scope = self as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage(message: unknown, transfers?: Transferable[]): void };
scope.onmessage = ({ data: request }) => {
  try { const island = generateIsland(request.cx, request.cz, request.seed); scope.postMessage({ id: request.id, island }, islandTransfers(island)); }
  catch (error) { scope.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }); }
};
