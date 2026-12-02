import type { Mode } from './types'

// NintendoClients Server List. System downloads (atumn) and game downloads
// (atum) are distinct services. Match exact hosts or dot-separated subdomains.
// https://github.com/kinnay/NintendoClients/wiki/Server-List
export const UPDATE_DOMAINS = [
  'sun.hac.lp1.d4c.nintendo.net',
  'atumn.hac.lp1.d4c.nintendo.net',
  'sun.p01.lp1.d4c.srv.nintendo.net',
  'atumn.p01.lp1.d4c.srv.nintendo.net',
  'aqua.p01.lp1.d4c.srv.nintendo.net',
] as const

// Domain facts compiled by openwrt-nintendo-guard from 90DNS.
// https://github.com/puppywang/openwrt-nintendo-guard/blob/main/docs/nintendo-services.md
export const NINTENDO_DOMAINS = [
  'nintendo.at',
  'nintendo.be',
  'nintendo.ch',
  'nintendo.co.jp',
  'nintendo.co.kr',
  'nintendo.co.nz',
  'nintendo.co.uk',
  'nintendo.co.za',
  'nintendo.com',
  'nintendo.com.au',
  'nintendo.com.hk',
  'nintendo.de',
  'nintendo.dk',
  'nintendo.es',
  'nintendo.fi',
  'nintendo.fr',
  'nintendo.gr',
  'nintendo.hu',
  'nintendo.it',
  'nintendo.jp',
  'nintendo.net',
  'nintendo.nl',
  'nintendo.no',
  'nintendo.pl',
  'nintendo.pt',
  'nintendo.ru',
  'nintendo.se',
  'nintendo.tw',
  'nintendo-europe.com',
  'nintendods.cz',
  'nintendoswitch.cn',
  'nintendoswitch.com',
  'nintendoswitch.com.cn',
  'nintendowifi.net',
  'nega-lp1-upload.s3.us-east-1.amazonaws.com',
  'scsi-upload-lp1.s3.us-west-2.amazonaws.com',
] as const

// These exact exceptions preserve the console's connection and speed tests.
// https://github.com/kinnay/NintendoClients/wiki/Connection-Test
export const CONNECTION_TEST_DOMAINS = [
  'conntest.nintendowifi.net',
  'ctest.cdn.nintendo.net',
  'ctest-ul-lp1.cdn.nintendo.net',
  'ctest-dl-lp1.cdn.nintendo.net',
  'api.hac.lp1.ctest.srv.nintendo.net',
  'ctest.p01.ctest.srv.nintendo.net',
  'ctest-ipv6.p01.ctest.srv.nintendo.net',
  'ctest-dl.p01.lp1.ctest.srv.nintendo.net',
  'ctest-ul.p01.lp1.ctest.srv.nintendo.net',
  'api.p01.lp1.ctest.srv.nintendo.net',
] as const

export function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, '')
}

function matches(hostname: string, domains: readonly string[]): boolean {
  return domains.some(domain => hostname === domain || hostname.endsWith(`.${domain}`))
}

export function isBlocked(hostname: string, mode: Mode): boolean {
  const host = normalizeHostname(hostname)
  if (mode === 'download')
    return false
  if (mode === 'updates')
    return matches(host, UPDATE_DOMAINS)
  if ((CONNECTION_TEST_DOMAINS as readonly string[]).includes(host))
    return false
  return matches(host, NINTENDO_DOMAINS)
}
