export const SESSION_COOKIES = ['gym.session_token', '__Secure-gym.session_token'] as const;

export function hasSessionCookie(names: Iterable<string>): boolean {
  const present = new Set(names);
  return SESSION_COOKIES.some((name) => present.has(name));
}
