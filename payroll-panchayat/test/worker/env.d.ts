// Types for the bindings the Worker tests receive from cloudflare:test.
import type { Env as WorkerEnv } from '../../src/worker/lib';

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    }
  }
}
export {};
