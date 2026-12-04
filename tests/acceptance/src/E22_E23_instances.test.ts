// E22/E23 need real, separately running instances (kill one mid-request; send the same request to another). They run
// against the deployed preview in G3 (T903). Until then they are skipped here with the task id, per T900.
import { describe, it } from 'vitest';

describe('instances (deployed environment)', () => {
  it.skip('E22_kill_an_instance_mid_request_loses_no_committed_data (T903/G3: needs a deployed preview)', () => {});
  it.skip('E23_same_authenticated_request_on_another_instance_gives_the_same_result (T903/G3: needs a deployed preview)', () => {});
});
