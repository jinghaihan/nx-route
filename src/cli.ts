import type { Buffer } from 'node:buffer'
import type { LocalNetwork } from './network'
import type { Mode, ProxyOptions } from './types'
import process from 'node:process'
import * as p from '@clack/prompts'
import c from 'ansis'
import { cac } from 'cac'
import { readPreferences, resolveConfig, savePreferences } from './config'
import { MODE_LABELS, NAME, VERSION } from './constants'
import { Cancelled, selectMode, selectNetwork, selectProxyPort } from './prompts'
import { createProxy } from './proxy'

async function startProxy(network: LocalNetwork, port: number, options: ProxyOptions) {
  const proxy = createProxy(options)
  try {
    const address = await proxy.listen(network.address, port)
    return { proxy, port: address.port }
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE')
      throw error
    const address = await proxy.listen(network.address, 0)
    return { proxy, port: address.port }
  }
}

async function run(): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error('Run nx-route in an interactive terminal.')

  p.intro(`${c.cyan(NAME)} ${c.dim(`v${VERSION}`)}`)
  const config = await resolveConfig()
  const previous = await readPreferences()
  const mode: Mode = await selectMode(previous.mode)
  const upstreamPort = mode === 'download' ? await selectProxyPort(config, previous) : undefined
  const network = await selectNetwork(config, previous.interfaceName)

  const { proxy, port } = await startProxy(network, config.port, {
    mode,
    upstreamPort,
    onEvent(event) {
      if (event.action === 'blocked')
        p.log.warn(`Blocked · ${event.hostname}`)
      if (event.action === 'error')
        p.log.error(`Connection failed · ${event.hostname} · ${event.message}`)
    },
  })
  try {
    await savePreferences({
      mode,
      interfaceName: network.name,
      proxyPort: upstreamPort ?? previous.proxyPort,
    })
  }
  catch {
    p.log.warn('Could not save preferences. The proxy will keep running.')
  }

  p.note([
    `Server   ${c.bold(network.address)}`,
    `Port     ${c.bold(String(port))}`,
    '',
    MODE_LABELS[mode],
    upstreamPort ? `Clash · 127.0.0.1:${upstreamPort}` : 'Direct connection',
  ].join('\n'), 'Switch Wi-Fi proxy settings')
  if (mode !== 'download') {
    p.log.info('Filtering covers requests sent through this proxy. Firmware protection is unverified.')
    if (mode === 'nintendo')
      p.log.info('Nintendo downloads and Zelda Notes will be blocked. Connection tests remain available.')
  }

  p.log.success('Proxy ready · Ctrl+C to stop')

  const input = process.stdin
  const wasRaw = input.isRaw
  let stop: () => void = () => {}
  const onInput = (chunk: Buffer) => {
    if (chunk.includes(3))
      stop()
  }
  try {
    await new Promise<void>((resolve) => {
      stop = resolve
      process.once('SIGINT', stop)
      process.once('SIGTERM', stop)
      input.on('data', onInput)
      input.setRawMode(true)
      input.resume()
    })
  }
  finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    input.off('data', onInput)
    input.setRawMode(wasRaw)
    input.pause()
    await proxy.close()
  }
  const { allowed, blocked, errors } = proxy.stats
  p.outro(`Proxy stopped · Allowed ${allowed} · Blocked ${blocked} · Errors ${errors}`)
}

try {
  const cli = cac(NAME)
  cli.command('', 'Choose a mode and start a local Switch proxy').action(run)
  cli.help()
  cli.version(VERSION)
  cli.parse(process.argv, { run: false })
  await cli.runMatchedCommand()
}
catch (error) {
  if (error instanceof Cancelled) {
    p.cancel('Cancelled')
  }
  else {
    const message = error instanceof Error ? error.message : String(error)
    p.log.error(message)
    process.exitCode = 1
  }
}
