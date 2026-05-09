import { API_BASE_URL, REQUEST_TIMEOUT_MS } from "./config";

export function apiBaseUrl() {
  return String(API_BASE_URL || "").replace(/\/+$/, "");
}

export function isApiConfigured() {
  return !!apiBaseUrl();
}

async function fetchWithTimeout(url, options = {}) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeout = setTimeout(() => {
    if (controller) {
      controller.abort();
    }
  }, REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller?.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonResponse(response) {
  const rawText = await response.text();
  let payload = {};
  try {
    payload = rawText ? JSON.parse(rawText) : {};
  } catch (error) {
    payload = { detail: rawText || "Unexpected response from server." };
  }
  if (!response.ok) {
    const detail = typeof payload.detail === "string" ? payload.detail : `Request failed with status ${response.status}`;
    throw new Error(detail);
  }
  return payload;
}

export async function apiRequest(path, options = {}) {
  if (!isApiConfigured()) {
    throw new Error("API base URL is not configured.");
  }
  const headers = {
    ...(options.headers || {}),
  };
  const response = await fetchWithTimeout(`${apiBaseUrl()}${path}`, { ...options, headers });
  return readJsonResponse(response);
}

export function buildMediaUrl(photoUrl) {
  if (!photoUrl) {
    return null;
  }
  if (String(photoUrl).startsWith("http")) {
    return photoUrl;
  }
  return `${apiBaseUrl()}${String(photoUrl).startsWith("/") ? "" : "/"}${photoUrl}`;
}
