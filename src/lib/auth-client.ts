import { createAuthClient } from "better-auth/react";

export interface AuthClientSession {
  session: {
    id: string;
    userId: string;
    expiresAt: string | Date;
  };
  user: {
    id: string;
    email: string;
    name: string;
    emailVerified?: boolean;
    image?: string | null;
  };
}

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : "",
  fetchOptions: {
    credentials: "include",
  },
});

export function useAuthSession(): {
  data: AuthClientSession | null;
  isPending: boolean;
} {
  const result = authClient.useSession();
  return {
    data: (result.data as unknown as AuthClientSession | null) ?? null,
    isPending: result.isPending,
  };
}
