import { describe, expect, it } from 'vitest'
import { CONNECTION_TEST_DOMAINS, isBlocked, NINTENDO_DOMAINS, UPDATE_DOMAINS } from '../src/rules'

describe('domain policies', () => {
  it.each(UPDATE_DOMAINS)('blocks %s in both filtering modes', (domain) => {
    expect(isBlocked(domain, 'updates')).toBe(true)
    expect(isBlocked(domain, 'nintendo')).toBe(true)
    expect(isBlocked(domain, 'download')).toBe(false)
  })

  it('keeps game downloads available in system update mode', () => {
    for (const host of [
      'atum.p01.lp1.d4c.srv.nintendo.net',
      'superfly.p01.lp1.d4c.srv.nintendo.net',
      'atum.hac.lp1.d4c.nintendo.net',
      'accounts.nintendo.com',
    ]) {
      expect(isBlocked(host, 'updates')).toBe(false)
      expect(isBlocked(host, 'nintendo')).toBe(true)
    }
  })

  it('normalizes case and trailing DNS dots', () => {
    expect(isBlocked('SUN.P01.LP1.D4C.SRV.NINTENDO.NET.', 'updates')).toBe(true)
    expect(isBlocked('child.sun.p01.lp1.d4c.srv.nintendo.net', 'updates')).toBe(true)
  })

  it('does not match lookalike domains or unrelated cloud tenants', () => {
    for (const host of [
      'notnintendo.net',
      'nintendo.net.example.com',
      'sun.p01.lp1.d4c.srv.nintendo.net.example.com',
      'another-bucket.s3.us-east-1.amazonaws.com',
      'example.com',
    ]) {
      expect(isBlocked(host, 'updates')).toBe(false)
      expect(isBlocked(host, 'nintendo')).toBe(false)
    }
  })

  it.each(NINTENDO_DOMAINS)('blocks the known Nintendo service %s', (domain) => {
    expect(isBlocked(domain, 'nintendo')).toBe(true)
  })

  it.each(CONNECTION_TEST_DOMAINS)('preserves the exact connection test %s', (domain) => {
    expect(isBlocked(domain, 'nintendo')).toBe(false)
    expect(isBlocked(`child.${domain}`, 'nintendo')).toBe(true)
  })
})
