import type { LoginInput, RegisterInput, User } from "@lexi/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { fetchMe, loginUser, logoutUser, registerUser } from "../api/auth";

export const meQueryKey = ["auth", "me"] as const;

export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => fetchMe(signal),
    retry: false,
  });
}

// Each session starts from an empty cache, so one user's cards never show up for the next user in the same tab.
function startSession(queryClient: QueryClient, user: User | null) {
  queryClient.removeQueries();
  queryClient.setQueryData(meQueryKey, user);
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterInput) => registerUser(input),
    onSuccess: (user) => startSession(queryClient, user),
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => loginUser(input),
    onSuccess: (user) => startSession(queryClient, user),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logoutUser,
    onSuccess: () => startSession(queryClient, null),
  });
}
