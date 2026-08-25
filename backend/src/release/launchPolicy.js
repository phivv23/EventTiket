const { createHttpError } = require("../utils/httpError");
const { validateRuntimeConfig } = require("../config/runtime");

class LaunchPolicy {
  constructor({
    secureMode = false,
    stage = "R0",
    approvedEventIds = [],
    resaleEnabled = false,
    offlineCheckinEnabled = false,
    mutationsEnabled = true,
  } = {}) {
    this.secureMode = Boolean(secureMode);
    this.stage = stage;
    this.approvedEventIds = new Set(approvedEventIds);
    this.resaleEnabled = Boolean(resaleEnabled);
    this.offlineCheckinEnabled = Boolean(offlineCheckinEnabled);
    this.mutationsEnabled = Boolean(mutationsEnabled);
  }

  assertEvent(eventId, action = "mutation") {
    if (!this.secureMode) return true;
    if (!eventId || !this.approvedEventIds.has(eventId)) {
      throw createHttpError(403, `Event is outside the approved ${this.stage} launch scope`, "EVENT_OUTSIDE_LAUNCH_SCOPE", { action });
    }
    if (!this.mutationsEnabled && new Set(["purchase", "resale", "offline_checkin"]).has(action)) {
      throw createHttpError(503, "Commercial launch mutations are stopped by the operator", "LAUNCH_STOPPED", { action });
    }
    return true;
  }

  assertResale(eventId) {
    this.assertEvent(eventId, "resale");
    if (this.secureMode && (this.stage !== "R2" || !this.resaleEnabled)) {
      throw createHttpError(503, `Resale is disabled during ${this.stage}`, "RESALE_LAUNCH_DISABLED");
    }
    return true;
  }

  assertOfflineCheckin(eventId) {
    this.assertEvent(eventId, "offline_checkin");
    if (this.secureMode && (this.stage !== "R2" || !this.offlineCheckinEnabled)) {
      throw createHttpError(503, `Offline check-in is disabled during ${this.stage}`, "OFFLINE_CHECKIN_LAUNCH_DISABLED");
    }
    return true;
  }
}

function fromEnvironment(env = process.env) {
  const runtime = validateRuntimeConfig(env);
  return new LaunchPolicy({
    secureMode: runtime.secureMode,
    stage: runtime.launchStage,
    approvedEventIds: runtime.pilotEventIds,
    resaleEnabled: runtime.enableResale,
    offlineCheckinEnabled: runtime.enableOfflineCheckin,
    mutationsEnabled: runtime.launchMutationsEnabled,
  });
}

module.exports = fromEnvironment();
module.exports.LaunchPolicy = LaunchPolicy;
module.exports.fromEnvironment = fromEnvironment;
