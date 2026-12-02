import type { Preferences } from './config'
import type { LocalNetwork } from './network'
import type { Mode, Options } from './types'
import * as p from '@clack/prompts'
import { validPort } from './config'
import { detectProxyPort, localNetworks, verifyProxyPort } from './network'

export class Cancelled extends Error {}

function answer<T>(value: T | symbol): T {
  if (p.isCancel(value))
    throw new Cancelled()
  return value as T
}

export async function selectMode(previous?: Mode): Promise<Mode> {
  return answer(await p.select({
    message: 'What would you like to do?',
    initialValue: previous ?? 'download',
    options: [
      { value: 'download' as const, label: 'Download acceleration', hint: 'Forward through your local Clash proxy' },
      { value: 'nintendo' as const, label: 'Block Nintendo services', hint: 'Keep connection tests available' },
      { value: 'updates' as const, label: 'Block known system updates', hint: 'Keep other services available' },
    ],
  }))
}

export async function selectNetwork(config: Options, previous?: string): Promise<LocalNetwork> {
  const networks = localNetworks()
  if (config.host) {
    const network = networks.find(network => network.address === config.host)
    if (!network)
      throw new Error(`${config.host} is not an available LAN address. Connect to Wi-Fi or Ethernet.`)
    return network
  }
  if (!networks.length)
    throw new Error('No LAN address found. Connect this computer and your Switch to the same Wi-Fi or Ethernet network.')
  if (networks.length === 1)
    return networks[0]
  const selected = answer(await p.select({
    message: 'Network shared with your Switch',
    initialValue: networks.find(network => network.name === previous)?.address,
    options: networks.map(network => ({
      value: network.address,
      label: `${network.name} · ${network.address}`,
    })),
  }))
  return networks.find(network => network.address === selected)!
}

export async function selectProxyPort(config: Options, previous: Preferences): Promise<number> {
  const check = p.spinner()
  check.start('Looking for a local Clash proxy')
  let detected: number | undefined
  try {
    detected = await detectProxyPort(config.proxyPort ?? previous.proxyPort)
  }
  catch (error) {
    check.stop('Local proxy check failed')
    throw error
  }
  if (detected) {
    check.stop(`Local proxy found · 127.0.0.1:${detected}`)
    return detected
  }
  check.stop('Could not detect a local Clash proxy')
  p.log.info('Open Clash and enter its HTTP or Mixed port.')

  while (true) {
    const value = answer(await p.text({
      message: 'Proxy port',
      placeholder: '7890',
      initialValue: String(config.proxyPort ?? previous.proxyPort ?? ''),
      validate: value => !value || !/^\d+$/.test(value) || !validPort(Number(value))
        ? 'Enter a port between 1 and 65535.'
        : undefined,
    }))
    const port = Number(value)
    check.start(`Checking 127.0.0.1:${port}`)
    if (await verifyProxyPort(port)) {
      check.stop('Local proxy connected')
      return port
    }
    check.stop('Could not connect to an HTTP proxy on that port')
    p.log.info('Check that Clash is running and that this is its HTTP or Mixed port.')
  }
}
