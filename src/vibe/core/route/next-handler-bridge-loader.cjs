"use strict";

// Replace the resolved registry file for every caller except its server entry.
module.exports = function nextHandlerBridgeLoader() {
  return 'export { getRouteHandler, isRouteExcludedFromBuild } from "../../vibe/core/route/next-handler-registry";';
};
