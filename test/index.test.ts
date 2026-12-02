import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { readPreferences, savePreferences } from '../src/config'
import { defineConfig } from '../src/index'

const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function preferences() {
  const directory = await mkdtemp(join(tmpdir(), 'nx-route-test-'))
  directories.push(directory)
  return join(directory, 'nx-route', 'preferences.json')
}

describe('configuration', () => {
  it('exposes the starter configuration helper', () => {
    expect(defineConfig({ port: 8788 })).toEqual({ port: 8788 })
  })

  it('remembers the mode and proxy port without pinning a stale LAN IP', async () => {
    const file = await preferences()
    await savePreferences({ mode: 'updates', proxyPort: 7890, interfaceName: 'en0' }, file)
    expect(await readPreferences(file)).toEqual({ mode: 'updates', proxyPort: 7890, interfaceName: 'en0' })
    expect(await readFile(file, 'utf8')).not.toContain('192.168.')
    await savePreferences({ mode: 'download', proxyPort: 7897, interfaceName: 'en0' }, file)
    expect((await readPreferences(file)).mode).toBe('download')
  })

  it('recovers from absent and malformed saved preferences', async () => {
    const file = await preferences()
    expect(await readPreferences(file)).toEqual({})
    await savePreferences({}, file)
    await writeFile(file, '{broken')
    expect(await readPreferences(file)).toEqual({})
    await writeFile(file, JSON.stringify({ mode: 'invalid', proxyPort: -10, interfaceName: 5 }))
    expect(await readPreferences(file)).toEqual({})
  })
})
