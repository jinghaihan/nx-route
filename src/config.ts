import type { ConfigOptions, Mode, Options } from './types'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import process from 'node:process'
import { dirname, join } from 'pathe'
import { createConfigLoader } from 'unconfig'
import { DEFAULT_OPTIONS } from './constants'

export interface Preferences {
  mode?: Mode
  proxyPort?: number
  interfaceName?: string
}

export function preferencesFile(): string {
  const directory = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(directory, 'nx-route', 'preferences.json')
}

export async function readPreferences(file = preferencesFile()): Promise<Preferences> {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'))
    return {
      mode: ['download', 'updates', 'nintendo'].includes(data?.mode) ? data.mode : undefined,
      proxyPort: validPort(data?.proxyPort) ? data.proxyPort : undefined,
      interfaceName: typeof data?.interfaceName === 'string' ? data.interfaceName : undefined,
    }
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError)
      return {}
    throw error
  }
}

export async function savePreferences(preferences: Preferences, file = preferencesFile()): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(preferences, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
}

export function validPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535
}

export async function resolveConfig(): Promise<Options> {
  const loader = createConfigLoader<ConfigOptions>({
    sources: [{ files: ['nx-route.config'], extensions: ['ts'] }],
    merge: false,
  })
  const loaded = await loader.load()
  const config = { ...DEFAULT_OPTIONS, ...loaded.config }
  if (!validPort(config.port))
    throw new Error('The listen port must be between 1 and 65535.')
  if (config.proxyPort !== undefined && !validPort(config.proxyPort))
    throw new Error('The proxy port must be between 1 and 65535.')
  if (config.host !== undefined && typeof config.host !== 'string')
    throw new Error('The listen address must be a local IPv4 address.')
  return config
}
