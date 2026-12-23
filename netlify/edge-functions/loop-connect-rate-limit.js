// Protect only the EMG Loop Connect entrypoints before they reach Next.js.
// Native Netlify per-IP/domain limits complement (not replace) the persistent
// per-client and per-grant throttles in the application. No credentials,
// request bodies, or responses are read, modified, cached, or logged here.
export default function connectorRateLimit() {
  return;
}

export const config = {
  path: [
    "/api/connector/*",
    "/app/connections/chatgpt/authorize",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/api/connector/mcp",
  ],
  rateLimit: {
    windowLimit: 300,
    windowSize: 60,
    aggregateBy: ["ip", "domain"],
    action: "rate_limit",
  },
  onError: "fail",
};
