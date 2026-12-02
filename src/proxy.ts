import type { ClientRequest, IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import type { ProxyOptions } from './types'
import { Buffer } from 'node:buffer'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { isBlocked, normalizeHostname } from './rules'

const HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]

function headersWithoutHopByHop(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const copy: OutgoingHttpHeaders = { ...headers }
  const nominated = (headers.connection || '').split(',').map(value => value.trim().toLowerCase())
  for (const name of [...HOP_HEADERS, ...nominated])
    delete copy[name]
  return copy
}

function parseTarget(authority: string): URL {
  if (!/^(?:\[[\da-f:.]+\]|[\w.-]+):\d+$/i.test(authority))
    throw new Error('Invalid CONNECT destination.')
  const target = new URL(`http://${authority}`)
  if (!Number.isInteger(Number(authority.slice(authority.lastIndexOf(':') + 1)))
    || Number(authority.slice(authority.lastIndexOf(':') + 1)) < 1
    || !target.hostname) {
    throw new Error('Invalid CONNECT destination.')
  }
  return target
}

function rawReply(socket: Duplex, code: number, reason: string): void {
  socket.end(`HTTP/1.1 ${code} ${reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)
}

export function createProxy(options: ProxyOptions) {
  if (options.mode === 'download' && options.upstreamPort === undefined)
    throw new Error('Download acceleration requires a local proxy port.')

  const timeout = options.timeout ?? 15_000
  const sockets = new Set<Duplex>()
  const pending = new Set<ClientRequest>()
  let stopping = false
  const stats = { allowed: 0, blocked: 0, errors: 0 }

  function track<T extends Duplex>(socket: T): T {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    return socket
  }

  function blocked(hostname: string): boolean {
    const action = isBlocked(hostname, options.mode) ? 'blocked' : 'allowed'
    stats[action]++
    options.onEvent?.({ action, hostname })
    return action === 'blocked'
  }

  function reportError(hostname: string, error: Error): void {
    stats.errors++
    options.onEvent?.({ action: 'error', hostname, message: error.message })
  }

  const server = createServer((incoming, response) => {
    let target: URL
    try {
      target = new URL(incoming.url || '')
      if (target.protocol !== 'http:' || target.username || target.password || !target.hostname)
        throw new Error('Use an absolute HTTP URL or CONNECT for HTTPS.')
    }
    catch {
      incoming.resume()
      response.writeHead(400).end('Invalid proxy request.\n')
      return
    }

    const hostname = normalizeHostname(target.hostname)
    if (stopping || blocked(hostname)) {
      incoming.resume()
      response.writeHead(stopping ? 503 : 403).end('Request blocked by nx-route.\n')
      return
    }

    const headers = headersWithoutHopByHop(incoming.headers)
    headers.host = target.host
    headers.connection = 'close'
    const outbound = request({
      hostname: options.upstreamPort ? '127.0.0.1' : hostname.replace(/^\[|\]$/g, ''),
      port: options.upstreamPort ?? (target.port || 80),
      method: incoming.method,
      path: options.upstreamPort ? target.href : target.pathname + target.search,
      headers,
      agent: false,
    })
    pending.add(outbound)
    const deadline = setTimeout(() => outbound.destroy(new Error('Destination timed out.')), timeout)
    outbound.once('close', () => {
      clearTimeout(deadline)
      pending.delete(outbound)
    })
    outbound.on('socket', socket => track(socket))
    outbound.on('response', (upstream) => {
      clearTimeout(deadline)
      if (response.destroyed) {
        upstream.destroy()
        return
      }
      response.writeHead(upstream.statusCode || 502, headersWithoutHopByHop(upstream.headers))
      upstream.on('error', () => response.destroy())
      upstream.on('aborted', () => response.destroy())
      upstream.pipe(response)
    })
    outbound.setTimeout(timeout, () => outbound.destroy(new Error('Connection timed out.')))
    outbound.on('error', (error) => {
      clearTimeout(deadline)
      if (response.destroyed)
        return
      reportError(hostname, error)
      if (response.headersSent)
        response.destroy()
      else
        response.writeHead(502).end('Could not connect to the destination.\n')
    })
    incoming.on('aborted', () => outbound.destroy())
    incoming.on('error', () => outbound.destroy())
    response.on('close', () => outbound.destroy())
    incoming.pipe(outbound)
  })

  server.on('connection', (socket) => {
    track(socket)
    socket.on('error', () => {})
  })

  server.on('connect', (incoming, client, head) => {
    let target: URL
    try {
      target = parseTarget(incoming.url || '')
    }
    catch {
      rawReply(client, 400, 'Bad Request')
      return
    }
    const hostname = normalizeHostname(target.hostname)
    if (stopping || blocked(hostname)) {
      rawReply(client, stopping ? 503 : 403, 'Forbidden')
      return
    }

    let established = false
    let remote: Socket | undefined
    let tunnelRequest: ClientRequest | undefined
    const deadline = setTimeout(() => fail(new Error('Tunnel timed out.')), timeout)

    function fail(error: Error): void {
      clearTimeout(deadline)
      remote?.destroy()
      tunnelRequest?.destroy()
      if (client.destroyed)
        return
      reportError(hostname, error)
      if (established)
        client.destroy()
      else
        rawReply(client, 502, 'Bad Gateway')
    }

    function bridge(socket: Socket, buffered = Buffer.alloc(0)): void {
      clearTimeout(deadline)
      remote = track(socket)
      remote.on('error', fail)
      if (client.destroyed || stopping) {
        remote.destroy()
        return
      }
      established = true
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (buffered.length)
        client.write(buffered)
      if (head.length)
        remote.write(head)
      remote.pipe(client)
      client.pipe(remote)
      remote.on('close', () => client.destroy())
    }

    client.once('close', () => {
      clearTimeout(deadline)
      remote?.destroy()
      tunnelRequest?.destroy()
    })

    if (options.upstreamPort) {
      tunnelRequest = request({
        hostname: '127.0.0.1',
        port: options.upstreamPort,
        method: 'CONNECT',
        path: `${target.hostname}:${target.port || 80}`,
        headers: { host: `${target.hostname}:${target.port || 80}` },
        agent: false,
      })
      pending.add(tunnelRequest)
      tunnelRequest.on('socket', socket => track(socket))
      tunnelRequest.once('close', () => pending.delete(tunnelRequest!))
      tunnelRequest.on('connect', (reply, socket, buffered) => {
        if (reply.statusCode !== 200) {
          socket.destroy()
          fail(new Error(`Local proxy rejected the tunnel (${reply.statusCode}).`))
          return
        }
        bridge(socket, buffered)
      })
      tunnelRequest.on('error', fail)
      tunnelRequest.on('response', (reply) => {
        reply.destroy()
        fail(new Error(`Local proxy rejected the tunnel (${reply.statusCode}).`))
      })
      tunnelRequest.end()
    }
    else {
      remote = track(connect({
        host: hostname.replace(/^\[|\]$/g, ''),
        port: Number(target.port || 80),
      }))
      remote.once('error', fail)
      remote.once('connect', () => bridge(remote!))
    }
  })

  server.on('clientError', (_, socket) => {
    if (!socket.destroyed)
      rawReply(socket, 400, 'Bad Request')
  })

  return {
    stats,
    async listen(host: string, port: number): Promise<AddressInfo> {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          server.off('error', reject)
          resolve()
        })
      })
      return server.address() as AddressInfo
    },
    async close(): Promise<void> {
      stopping = true
      for (const outbound of pending)
        outbound.destroy()
      for (const socket of sockets)
        socket.destroy()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error && (error as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING')
            reject(error)
          else
            resolve()
        })
      })
    },
  }
}
