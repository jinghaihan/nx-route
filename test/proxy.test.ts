import type { IncomingHttpHeaders, RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Buffer } from 'node:buffer'
import { once } from 'node:events'
import { createServer as createHTTPServer, request } from 'node:http'
import { connect, createServer as createTCPServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { verifyProxyPort } from '../src/network'
import { createProxy } from '../src/proxy'

const cleanups: (() => Promise<void> | void)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.reverse())
    await cleanup()
  cleanups.length = 0
})

async function serveHTTP(handler: RequestListener) {
  const server = createHTTPServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanups.push(() => new Promise<void>((resolve) => {
    server.closeAllConnections()
    server.close(() => resolve())
  }))
  return (server.address() as AddressInfo).port
}

async function proxy(mode: 'download' | 'updates' | 'nintendo' = 'updates', upstreamPort?: number) {
  const instance = createProxy({ mode, upstreamPort, timeout: 1000 })
  const address = await instance.listen('127.0.0.1', 0)
  cleanups.push(() => instance.close())
  return { ...instance, port: address.port }
}

function get(port: number, url: string, headers: IncomingHttpHeaders = {}) {
  return new Promise<{ status: number, headers: IncomingHttpHeaders, body: Buffer }>((resolve, reject) => {
    const outgoing = request({ hostname: '127.0.0.1', port, path: url, headers }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => resolve({
        status: response.statusCode!,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }))
    })
    outgoing.on('error', reject)
    outgoing.end()
  })
}

async function tunnel(port: number, authority: string, payload: Buffer) {
  const client = connect(port, '127.0.0.1')
  client.on('error', () => {})
  cleanups.push(() => {
    client.destroy()
  })
  await once(client, 'connect')
  const finished = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    client.on('data', chunk => chunks.push(Buffer.from(chunk)))
    client.on('error', reject)
    client.on('end', () => resolve(Buffer.concat(chunks)))
  })
  client.write(Buffer.concat([
    Buffer.from(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`),
    payload,
  ]))
  return finished
}

describe('hTTP forwarding', () => {
  it('streams downloads and preserves range headers', async () => {
    const content = Buffer.alloc(512 * 1024, 42)
    let receivedRange: string | undefined
    const destination = await serveHTTP((incoming, response) => {
      receivedRange = incoming.headers.range
      response.writeHead(206, {
        'content-length': content.length,
        'content-range': `bytes 0-${content.length - 1}/${content.length}`,
        'content-type': 'application/octet-stream',
      })
      response.write(content.subarray(0, 200_000))
      response.end(content.subarray(200_000))
    })
    const local = await proxy()
    const reply = await get(local.port, `http://127.0.0.1:${destination}/download?part=1`, { range: 'bytes=0-' })
    expect(reply.status).toBe(206)
    expect(reply.body).toEqual(content)
    expect(reply.headers['content-range']).toContain('bytes 0-')
    expect(receivedRange).toBe('bytes=0-')
  })

  it('blocks firmware requests before contacting an upstream', async () => {
    let calls = 0
    const upstream = await serveHTTP((_, response) => {
      calls++
      response.end('unexpected')
    })
    const local = await proxy('updates', upstream)
    const reply = await get(local.port, 'http://sun.p01.lp1.d4c.srv.nintendo.net/check')
    expect(reply.status).toBe(403)
    expect(calls).toBe(0)
    expect(local.stats.blocked).toBe(1)
  })

  it('forwards through the selected local HTTP proxy', async () => {
    const destination = await serveHTTP((_, response) => response.end('download'))
    const upstream = await proxy()
    const local = await proxy('download', upstream.port)
    const reply = await get(local.port, `http://127.0.0.1:${destination}/game`)
    expect(reply.body.toString()).toBe('download')
    expect(upstream.stats.allowed).toBe(1)
  })

  it('returns an error when the upstream is unavailable without connecting directly', async () => {
    let calls = 0
    const destination = await serveHTTP((_, response) => {
      calls++
      response.end('unexpected')
    })
    const unavailable = await proxy()
    const local = await proxy('download', unavailable.port)
    await unavailable.close()
    const reply = await get(local.port, `http://127.0.0.1:${destination}/game`)
    expect(reply.status).toBe(502)
    expect(calls).toBe(0)
  })

  it('strips proxy credentials and connection-specific headers', async () => {
    let received: IncomingHttpHeaders = {}
    const destination = await serveHTTP((incoming, response) => {
      received = incoming.headers
      response.end('ok')
    })
    const local = await proxy()
    await get(local.port, `http://127.0.0.1:${destination}/`, {
      'proxy-authorization': 'Basic secret',
      'connection': 'x-private',
      'x-private': 'secret',
    })
    expect(received['proxy-authorization']).toBeUndefined()
    expect(received['x-private']).toBeUndefined()
  })

  it('rejects malformed requests', async () => {
    const local = await proxy()
    expect((await get(local.port, '/relative-url')).status).toBe(400)
    expect((await get(local.port, 'ftp://example.com/file')).status).toBe(400)
  })
})

describe('cONNECT tunnels', () => {
  async function destination() {
    const server = createTCPServer((socket) => {
      socket.once('data', chunk => socket.end(chunk))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    cleanups.push(() => new Promise<void>(resolve => server.close(() => resolve())))
    return (server.address() as AddressInfo).port
  }

  it('preserves opaque bytes and the CONNECT request head', async () => {
    const target = await destination()
    const local = await proxy()
    const data = Buffer.from([0x16, 0x03, 0x03, 0x00, 0x05, 0x10, 0xFF])
    const reply = await tunnel(local.port, `127.0.0.1:${target}`, data)
    const separator = reply.indexOf('\r\n\r\n')
    expect(reply.subarray(0, separator).toString()).toContain('200 Connection Established')
    expect(reply.subarray(separator + 4)).toEqual(data)
  })

  it('chains opaque tunnels through the local proxy', async () => {
    const target = await destination()
    const upstream = await proxy()
    const local = await proxy('download', upstream.port)
    const data = Buffer.from('opaque TLS data')
    const reply = await tunnel(local.port, `127.0.0.1:${target}`, data)
    expect(reply.subarray(reply.indexOf('\r\n\r\n') + 4)).toEqual(data)
    expect(upstream.stats.allowed).toBe(1)
  })

  it('blocks HTTPS firmware destinations before opening a tunnel', async () => {
    const local = await proxy()
    const reply = await tunnel(local.port, 'atumn.p01.lp1.d4c.srv.nintendo.net:443', Buffer.alloc(0))
    expect(reply.toString()).toContain('403')
    expect(local.stats.allowed).toBe(0)
  })

  it('rejects malformed authorities and invalid ports', async () => {
    const local = await proxy()
    for (const authority of ['example.com:0', 'example.com:99999', 'user@example.com:443', 'example.com:443/path']) {
      const reply = await tunnel(local.port, authority, Buffer.alloc(0))
      expect(reply.toString()).toContain('400')
    }
  })

  it('verifies an HTTP proxy using only a loopback tunnel', async () => {
    const local = await proxy()
    expect(await verifyProxyPort(local.port)).toBe(true)
    const webUI = await serveHTTP((_, response) => response.end('Clash dashboard'))
    expect(await verifyProxyPort(webUI)).toBe(false)
  })

  it('shuts down active tunnels', async () => {
    const local = await proxy()
    const destination = await proxy()
    const client = connect(local.port, '127.0.0.1')
    client.on('error', () => {})
    cleanups.push(() => {
      client.destroy()
    })
    await once(client, 'connect')
    client.write(`CONNECT 127.0.0.1:${destination.port} HTTP/1.1\r\nHost: 127.0.0.1:${destination.port}\r\n\r\n`)
    await once(client, 'data')
    const closed = once(client, 'close')
    client.resume()
    await local.close()
    await closed
  })
})
