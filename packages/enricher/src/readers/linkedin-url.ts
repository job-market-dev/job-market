const WEB_PROTOCOLS = new Set(['http:', 'https:']);

function decodedPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export function linkedinPath(url: string): string | null {
  const parsed = URL.parse(url);
  if (parsed === null || !WEB_PROTOCOLS.has(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return null;
  return decodedPath(parsed.pathname);
}
