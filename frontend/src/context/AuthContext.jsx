import React, { createContext, useCallback, useContext, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { authService } from "../api/authService";
import { clearAccessToken, hasSessionHint } from "../lib/authStorage";
import { emitSiteEvent, SITE_EVENTS } from "../lib/siteEvents";
import { startPrivateRealtime } from "../lib/privateRealtime";
import { toast } from "react-hot-toast";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const queryClient = useQueryClient();

  const hasToken = hasSessionHint();

  const { data: user = null, isLoading, refetch } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: ({ signal }) => authService.me(signal),
    enabled: hasToken,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const setUser = useCallback((nextUser) => {
    queryClient.setQueryData(["auth", "me"], nextUser);
  }, [queryClient]);

  const applyAuthenticatedUser = (nextUser) => {
    queryClient.cancelQueries({ queryKey: ["auth", "me"], exact: true });
    queryClient.removeQueries({ queryKey: ["order"] });
    setUser(nextUser);
    return nextUser;
  };

  const signup = async (payload) => applyAuthenticatedUser(await authService.signup(payload));
  const login = async (payload) => applyAuthenticatedUser(await authService.login(payload));
  const adminLogin = async (payload) => applyAuthenticatedUser(await authService.adminLogin(payload));

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      clearAccessToken();
      await queryClient.cancelQueries({ queryKey: ["auth", "me"], exact: true });
      queryClient.removeQueries({ queryKey: ["order"] });
      setUser(null);
      queryClient.removeQueries({ queryKey: ["cart"] });
    }
  }, [queryClient, setUser]);

  useEffect(() => {
    if (!user) return undefined;

    let active = true;
    const stop = startPrivateRealtime({
      onEvent: async ({ event, data }) => {
        if (!active) return;
        switch (event) {
          case "profile.changed":
            if (data?.user) setUser(data.user);
            emitSiteEvent(SITE_EVENTS.privateProfileChanged, data || {});
            break;
          case "cart.changed":
            emitSiteEvent(SITE_EVENTS.privateCartChanged, data || {});
            break;
          case "orders.changed":
            emitSiteEvent(SITE_EVENTS.privateOrdersChanged, data || {});
            break;
          case "activities.changed":
            emitSiteEvent(SITE_EVENTS.privateActivitiesChanged, data || {});
            break;
          case "reviews.changed":
            emitSiteEvent(SITE_EVENTS.privateReviewsChanged, data || {});
            break;
          case "account.disabled":
          case "account.deleted":
            emitSiteEvent(SITE_EVENTS.privateAccountDisabled, data || {});
            toast.error("Your account session was closed by an administrator.");
            await logout();
            break;
          default:
            break;
        }
      },
      onAuthExpired: async () => {
        try {
          const refreshedUser = await authService.refresh();
          if (active && refreshedUser) {
            setUser(refreshedUser);
            return true;
          }
        } catch (error) {
          return false;
        }

        return false;
      },
      onError: (error) => {
        console.error("Private realtime connection error", error);
      },
    });
    return () => { active = false; stop(); };
  }, [logout, setUser, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isAdmin: user?.role === "admin" || user?.role === "ADMIN" || Boolean(user?.isAdmin),
        signup,
        login,
        adminLogin,
        logout,
        refreshUser: async () => {
          const result = await refetch();
          return result.data;
        },
        updateUser: (updates) => {
          queryClient.setQueryData(["auth", "me"], (currentUser) =>
            currentUser ? { ...currentUser, ...updates } : currentUser
          );
        },
        loading: hasToken && isLoading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
