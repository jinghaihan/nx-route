import type { NetworkInterfaceInfo } from 'node:os'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'

export interface LocalNetwork {
  name: string
  address: string
}

export function localNetworks(interfaces = networkInterfaces()): LocalNetwork[] {
  const networks: LocalNetwork[] = []
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (/^(?:lo\d*|utun\d*|tun\d*|tap\d*|docker\d*|veth|br-|bridge\d*|virbr|vmnet|vboxnet|tailscale|awdl|llw)/i.test(name))
      continue
    for (const network of addresses || []) {
      if (network.family !== 'IPv4' || network.internal || !privateIPv4(network))
        continue
      networks.push({ name, address: network.address })
    }
  }
  return networks
}

function privateIPv4(network: Pick<NetworkInterfaceInfo, 'address'>): boolean {
  const [a, b] = network.address.split('.').map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

// Probe only a loopback destination. Verifying the tunnel payload avoids
// mistaking a web UI, API port, or unrelated HTTP server for a working proxy.
export async function verifyProxyPort(port: number): Promise<boolean> {
  const marker = randomUUID()
  const target = createServer(socket => socket.end(marker))
  await new Promise<void>((resolve, reject) => {
    target.once('error', reject)
    target.listen(0, '127.0.0.1', () => resolve())
  })
  const address = target.address()
  if (!address || typeof address === 'string')
    throw new Error('Could not create a local proxy check.')

  return new Promise<boolean>((resolve) => {
    const destination = `127.0.0.1:${address.port}`
    const probe = request({
      hostname: '127.0.0.1',
      port,
      method: 'CONNECT',
      path: destination,
      headers: { host: destination },
      agent: false,
    })
    let tunnel: import('node:net').Socket | undefined
    let done = false
    const timer = setTimeout(finish, 1200, false)
    function finish(success: boolean): void {
      if (done)
        return
      done = true
      clearTimeout(timer)
      probe.destroy()
      tunnel?.destroy()
      target.close()
      resolve(success)
    }
    probe.on('connect', (response, socket, head) => {
      tunnel = socket
      socket.on('error', () => finish(false))
      if (done) {
        socket.destroy()
        return
      }
      if (response.statusCode !== 200) {
        finish(false)
        return
      }
      let payload = head.toString()
      const check = () => {
        if (payload.includes(marker))
          finish(true)
      }
      socket.on('data', (chunk) => {
        payload += chunk.toString()
        if (payload.length > 4096)
          finish(false)
        else
          check()
      })
      socket.on('end', () => finish(payload.includes(marker)))
      check()
    })
    probe.on('response', () => finish(false))
    probe.on('error', () => finish(false))
    probe.end()
  })
}

async function clashPorts(): Promise<number[]> {
  try {
    const { stdout } = await promisify(execFile)('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], {
      timeout: 2000,
      maxBuffer: 1024 * 1024,
    })
    let clash = false
    const ports = []
    for (const line of stdout.split('\n')) {
      if (line.startsWith('p'))
        clash = false
      if (line.startsWith('c'))
        clash = /clash|mihomo/i.test(line.slice(1))
      if (clash && line.startsWith('n')) {
        const match = /:(\d+)$/.exec(line)
        if (match)
          ports.push(Number(match[1]))
      }
    }
    return ports
  }
  catch {
    return []
  }
}

export async function detectProxyPort(preferred?: number): Promise<number | undefined> {
  if (preferred && await verifyProxyPort(preferred))
    return preferred
  const candidates = [...new Set([...await clashPorts(), 7890, 7897, 7892, 7893])]
    .filter(port => port !== preferred)
  const valid = await Promise.all(candidates.map(async port => await verifyProxyPort(port) ? port : undefined))
  return valid.find(port => port !== undefined)
}
