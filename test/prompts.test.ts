import type { NetworkInterfaceInfo } from 'node:os'
import * as p from '@clack/prompts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { detectProxyPort, verifyProxyPort } from '../src/network'
import { Cancelled, selectMode, selectProxyPort } from '../src/prompts'

vi.mock('@clack/prompts', () => ({
  select: vi.fn(),
  text: vi.fn(),
  isCancel: (value: unknown) => typeof value === 'symbol',
  log: { info: vi.fn() },
  spinner: () => ({ start: vi.fn(), stop: vi.fn() }),
}))

vi.mock('../src/network', async (original) => {
  const network = await original<typeof import('../src/network')>()
  return { ...network, detectProxyPort: vi.fn(), verifyProxyPort: vi.fn() }
})

beforeEach(() => vi.resetAllMocks())

describe('mode prompts', () => {
  it('defaults to download acceleration on the first run', async () => {
    vi.mocked(p.select).mockResolvedValue('download')
    expect(await selectMode()).toBe('download')
    const prompt = vi.mocked(p.select).mock.calls[0][0]
    expect(prompt.initialValue).toBe('download')
    expect(prompt.message).toBe('What would you like to do?')
  })

  it('always asks the user to select one of the three modes', async () => {
    vi.mocked(p.select).mockResolvedValue('updates')
    expect(await selectMode('download')).toBe('updates')
    const prompt = vi.mocked(p.select).mock.calls[0][0]
    expect(prompt.initialValue).toBe('download')
    expect(prompt.options.map(option => option.value)).toEqual(['download', 'nintendo', 'updates'])
  })

  it('cancels without starting a proxy', async () => {
    vi.mocked(p.select).mockResolvedValue(Symbol('cancel'))
    await expect(selectMode()).rejects.toBeInstanceOf(Cancelled)
  })
})

describe('local Clash discovery', () => {
  it('uses a detected local proxy without asking another question', async () => {
    vi.mocked(detectProxyPort).mockResolvedValue(7890)
    expect(await selectProxyPort({ port: 8787 }, {})).toBe(7890)
    expect(p.text).not.toHaveBeenCalled()
    expect(p.select).not.toHaveBeenCalled()
  })

  it('asks only for the port and retries a failed local check', async () => {
    vi.mocked(detectProxyPort).mockResolvedValue(undefined)
    vi.mocked(p.text).mockResolvedValueOnce('7890').mockResolvedValueOnce('7897')
    vi.mocked(verifyProxyPort).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    expect(await selectProxyPort({ port: 8787 }, {})).toBe(7897)
    expect(p.text).toHaveBeenCalledTimes(2)
    expect(p.select).not.toHaveBeenCalled()
  })

  it('validates a custom port before connecting', async () => {
    vi.mocked(detectProxyPort).mockResolvedValue(undefined)
    vi.mocked(p.text).mockResolvedValue('7890')
    vi.mocked(verifyProxyPort).mockResolvedValue(true)
    await selectProxyPort({ port: 8787 }, {})
    const validate = vi.mocked(p.text).mock.calls[0][0].validate!
    expect(validate('')).toBeTruthy()
    expect(validate('0')).toBeTruthy()
    expect(validate('65536')).toBeTruthy()
    expect(validate('http://localhost:7890')).toBeTruthy()
    expect(validate('7890')).toBeUndefined()
  })
})

describe('lAN addresses', () => {
  it('excludes loopback, VPN and common virtual networks', async () => {
    const { localNetworks } = await import('../src/network')
    const network = (address: string, internal = false) => ({
      address,
      internal,
      family: 'IPv4',
      netmask: '255.255.255.0',
      mac: '00:00:00:00:00:01',
      cidr: `${address}/24`,
    } satisfies NetworkInterfaceInfo)
    expect(localNetworks({
      lo0: [network('127.0.0.1', true)],
      utun0: [network('10.0.0.1')],
      bridge100: [network('192.168.64.1')],
      public: [network('203.0.113.2')],
      en0: [network('192.168.1.20')],
    })).toEqual([{ name: 'en0', address: '192.168.1.20' }])
  })
})
