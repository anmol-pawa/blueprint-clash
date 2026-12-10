#pragma once
// Change Storm 1: workers crash. Everything from api.h still holds.
#include "api.h"

namespace wf {

// Like makeEngine(), but an attempt that has not been reported within attemptTimeout ticks of being handed out
// counts as failed at exactly started + attemptTimeout (a report at that tick is already too late and is ignored).
// It then behaves like any failure at that tick: the next attempt is due at started + attemptTimeout + retryDelay,
// or the step fails and its downstream is skipped. This happens with time alone: stepStatus() and status() see it
// even if nobody called next() or report() since. makeEngine() is unchanged (attempts never time out).
// attemptTimeout must be positive; otherwise error is BadStep with an empty `where`.
Built makeTimedEngine(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps, long long attemptTimeout);

}  // namespace wf
