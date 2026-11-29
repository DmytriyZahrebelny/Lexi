import { beforeEach } from "vitest";

import { resetRateLimits } from "../lib/rate-limit";

// Rate-limit counters are module state; start every test with none.
beforeEach(() => {
  resetRateLimits();
});
