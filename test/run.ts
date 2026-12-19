/**
 * 测试入口（与老框架 `ts-node ./test/run.ts` 一致）
 *
 * 运行：
 *   ts-node test/run.ts        # 或 pnpm test:spec（在 mcall 仓库中）
 *
 * 契约：temp2 链文档 readme / spec / usage / prd / uml（收敛态）。
 * 注意：本仓库只带链文档，不含 mcall 实现；在 mcall 仓库内运行才可执行。
 */
import { runAll, installAsyncErrorHandlers } from './support/runner';

import './delay.test';
import './num.test';
import './gap.test';
import './wait.test';
import './batch.test';
import './common.test';

installAsyncErrorHandlers();

(async () => {
    const { fail, unexpected } = await runAll();
    process.exit(fail || unexpected ? 1 : 0);
})();
