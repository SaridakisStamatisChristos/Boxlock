import { prepare } from './prepare.ts';

export interface Request { readonly id: number; readonly name: string; readonly level: string }

self.addEventListener('message', (event: MessageEvent<Request>) => {
  const { id, name, level } = event.data;
  try {
    self.postMessage({ id, prepared: prepare(name, level) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
