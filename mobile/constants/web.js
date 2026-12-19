// Public website origin. Used (a) to build share links and (b) as the WebView's base URL for the PDF reader:
// the API only sends CORS headers to its allow-listed website origins, so the reader page must present one of them.
export const WEB_ORIGIN = (process.env.EXPO_PUBLIC_WEB_URL || "https://buildwithvishant.in").replace(/\/$/, "");

// The Playground website (public project links look like <origin>/p/<code>).
export const PLAYGROUND_ORIGIN = (process.env.EXPO_PUBLIC_PLAYGROUND_URL || "https://code.buildwithvishant.in").replace(/\/$/, "");
