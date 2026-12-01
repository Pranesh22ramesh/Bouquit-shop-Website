import api, { refreshSessionRequest, waitForRefresh } from "./axios";
import { advanceSessionVersion, clearAccessToken, getSessionVersion, setAccessToken } from "../lib/authStorage";

const applySession = (session) => {
  advanceSessionVersion();
  if (session?.token) setAccessToken(session.token);
  else clearAccessToken();
  return session?.user ?? null;
};

export const authService = {
  async signup(payload) {
    const { data } = await api.post("/auth/signup", payload);
    return applySession(data);
  },

  async login(payload) {
    const { data } = await api.post("/auth/login", payload);
    return applySession(data);
  },

  async adminLogin(payload) {
    const { data } = await api.post("/auth/admin/login", payload);
    return applySession(data);
  },

  async logout() {
    advanceSessionVersion();
    try {
      await waitForRefresh();
      await api.post("/auth/logout");
    } finally {
      clearAccessToken();
    }
  },

  async me(signal) {
    const { data } = await api.get("/auth/me", { signal });
    return data;
  },

  async refresh() {
    const version = getSessionVersion();
    const { data } = await refreshSessionRequest(version);
    if (version !== getSessionVersion()) return null;
    if (data?.token) setAccessToken(data.token);
    return data?.user ?? null;
  },

  async forgotPassword(email) {
    const { data } = await api.post("/auth/forgotpassword", { email });
    return data;
  },

  async resendVerification() {
    const { data } = await api.post("/auth/email-verification");
    return data;
  },

  async verifyEmail(token) {
    const { data } = await api.post("/auth/verify-email", { token });
    return data;
  },

  async resetPassword(token, payload) {
    const { data } = await api.put(`/auth/resetpassword/${token}`, payload);
    return applySession(data);
  },
};
