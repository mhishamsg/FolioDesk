import dns from 'dns/promises';
import net from 'net';

export class UnsafeUrlError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    return isBlockedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      return isBlockedIpv4(normalized.slice('::ffff:'.length));
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe80:')) return true; // link-local fe80::/10
    return false;
  }
  return true;
}

export async function validatePublicHttpsUrl(
  rawUrl: string,
  label = 'Site URL'
): Promise<{
  origin: string;
  normalizedUrl: string;
  host: string;
  pathname: string;
}> {
  let candidate = (rawUrl || '').trim();
  if (!candidate) {
    throw new UnsafeUrlError(`Please enter a valid ${label} (for example, https://example.com).`, 400);
  }
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new UnsafeUrlError(`Invalid ${label} format.`, 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new UnsafeUrlError(`${label} must use HTTPS.`, 400);
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError(`Do not embed credentials inside the ${label}.`, 400);
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host =
    rawHost.startsWith('[') && rawHost.endsWith(']')
      ? rawHost.slice(1, -1)
      : rawHost;
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new UnsafeUrlError(`Local or internal hostnames are not permitted for ${label}.`, 400);
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new UnsafeUrlError(`Private or reserved IP addresses are not permitted for ${label}.`, 400);
    }
  } else {
    try {
      const addresses = await dns.lookup(host, { all: true, verbatim: true });
      if (!addresses || addresses.length === 0) {
        throw new UnsafeUrlError(`Could not resolve host "${host}".`, 400);
      }
      for (const addr of addresses) {
        if (isBlockedIp(addr.address)) {
          throw new UnsafeUrlError(`Host "${host}" resolves to a restricted network address.`, 400);
        }
      }
    } catch (err) {
      if (err instanceof UnsafeUrlError) throw err;
      throw new UnsafeUrlError(`Unable to verify DNS resolution for "${host}".`, 400);
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedUrl = `${parsed.origin}${cleanPath}`.slice(0, 256);

  return {
    origin: parsed.origin,
    normalizedUrl,
    host,
    pathname: cleanPath,
  };
}
