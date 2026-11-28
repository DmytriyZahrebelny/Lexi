import { userSchema, type LoginInput, type RegisterInput, type User } from "@lexi/shared";

import { apiRequest, decode } from "./http";

export async function registerUser(input: RegisterInput): Promise<User> {
  const data = await apiRequest("/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return decode(userSchema, data);
}

export async function loginUser(input: LoginInput): Promise<User> {
  const data = await apiRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return decode(userSchema, data);
}

export async function logoutUser(): Promise<void> {
  await apiRequest("/auth/logout", { method: "POST" });
}

export async function fetchMe(signal?: AbortSignal): Promise<User> {
  const data = await apiRequest("/auth/me", { method: "GET", signal });
  return decode(userSchema, data);
}
