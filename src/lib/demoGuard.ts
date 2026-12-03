export const DEMO_USER_EMAIL = "demo@rentello.in";

export function isDemoUser(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === DEMO_USER_EMAIL;
}