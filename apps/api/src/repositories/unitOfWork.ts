/**
 * Groups every store call a request makes so they are saved together or not at all.
 * The in-memory stores have nothing to undo, so they use the pass-through version below.
 */
export interface UnitOfWork {
  run<T>(institutionId: string, fn: () => Promise<T>): Promise<T>;
}

export const passThroughUnitOfWork: UnitOfWork = {
  run: (_institutionId, fn) => fn(),
};
