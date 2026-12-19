// Native macOS file events are unavailable in the development sandbox.
export default { watchOptions: { pollIntervalMs: 1500 } };
