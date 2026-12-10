/**
 * What it is: the one HTTP POST that the analytics vendors (Braze, AirBridge) use, as an injectable function.
 * Why it exists: trackers never call the network directly, so tests can replace it with a fake and check
 *   the request without sending anything.
 * Used by: BrazeTracker, AirBridgeTracker, analyticsWiring.ts (the real `fetch` is the default).
 */

export interface PostRequest {
  headers: Record<string, string>;
  body: string;
}

export interface PostResponse {
  ok: boolean;
  status: number;
}

/** Sends a JSON POST and resolves with the HTTP status. Rejects on network errors. */
export type HttpPost = (url: string, request: PostRequest) => Promise<PostResponse>;

/** Real POST, using Node's built-in fetch (no extra dependency). */
export const fetchPost: HttpPost = async (url, request) => {
  const response = await fetch(url, { method: 'POST', headers: request.headers, body: request.body });
  return { ok: response.ok, status: response.status };
};
