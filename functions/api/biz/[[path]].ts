import { handleBizProxy, type ServiceBinding } from '../../../server/biz/proxy';

interface Env {
  /** The private subsola-business Worker (wrangler.toml [[services]]); absent on other copies. */
  BIZ?: ServiceBinding;
}

/** Every path under /api/biz goes to the hosted business Worker, unchanged (docs/biz-api.md). */
export const onRequest = ({ request, env }: { request: Request; env: Env }) =>
  handleBizProxy(request, env.BIZ);
