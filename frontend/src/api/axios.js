import axios from "axios";
import { clearAccessToken, getAccessToken, getSessionVersion, setAccessToken } from "../lib/authStorage";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || "/api",
  withCredentials: true,
  headers: { 'X-Requested-With': 'shop-web' },
  timeout: 20000, // 20 second timeout — prevents infinite loading when backend is down
});

let activeRefresh = null;

export function refreshSessionRequest(version = getSessionVersion()) {
  if (activeRefresh?.version !== version) {
    const job = { version, promise: api.post("/auth/refresh", undefined, { _sessionVersion: version }) };
    activeRefresh = job;
    job.promise.then(
      () => { if (activeRefresh === job) activeRefresh = null; },
      () => { if (activeRefresh === job) activeRefresh = null; },
    );
  }
  return activeRefresh.promise;
}

export async function waitForRefresh() {
  await activeRefresh?.promise.catch(() => {});
}

api.interceptors.request.use((config) => {
  config._sessionVersion ??= getSessionVersion();
  if (config._sessionVersion !== getSessionVersion()) throw new axios.CanceledError('Session changed');
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      originalRequest && !originalRequest._retry &&
      !originalRequest.signal?.aborted &&
      originalRequest._sessionVersion === getSessionVersion() &&
      !String(originalRequest?.url || "").includes("/auth/login") &&
      !String(originalRequest?.url || "").includes("/auth/signup") &&
      !String(originalRequest?.url || "").includes("/auth/admin/login") &&
      !String(originalRequest?.url || "").includes("/auth/refresh") &&
      !String(originalRequest?.url || "").includes("/auth/logout")
    ) {
      originalRequest._retry = true;

      try {
        const version = originalRequest._sessionVersion;
        const { data } = await refreshSessionRequest(version);
        if (version !== getSessionVersion() || originalRequest.signal?.aborted) return Promise.reject(error);

        if (data?.token) {
          setAccessToken(data.token);
          originalRequest.headers.Authorization = `Bearer ${data.token}`;
          return api(originalRequest);
        }
      } catch (refreshError) {
        if (originalRequest._sessionVersion === getSessionVersion()) clearAccessToken();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
