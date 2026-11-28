import type { ZodType } from "zod";

export class NetworkError extends Error {
  readonly name = "NetworkError";

  constructor(options?: ErrorOptions) {
    super("Could not reach the server. Check your connection and try again.", options);
  }
}

export class HttpError extends Error {
  readonly name = "HttpError";

  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type ApiError = NetworkError | HttpError;

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

async function fetchResponse(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch (cause) {
    // Let TanStack Query's cancellation through untouched.
    if (init?.signal?.aborted) {
      throw cause;
    }
    throw new NetworkError({ cause });
  }
}

async function readBody(response: Response): Promise<unknown> {
  let body: unknown;
  try {
    const text = await response.text();
    body = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    throw new HttpError(response.status, "Received an invalid response body.");
  }
  if (!response.ok) {
    throw new HttpError(response.status, extractErrorMessage(body, response.status));
  }
  return body;
}

function extractErrorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return `Request failed with status ${status}.`;
}

export function decode<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(500, "The server returned an unexpected response.");
  }
  return result.data;
}

export async function apiRequest(path: string, init?: RequestInit): Promise<unknown> {
  return readBody(await fetchResponse(path, init));
}
