import type { Options } from './types'
import pkg from '../package.json'

export const NAME = pkg.name
export const VERSION = pkg.version
export const DEFAULT_OPTIONS: Options = { port: 8787 }

export const MODE_LABELS = {
  download: 'Download acceleration',
  updates: 'Block known system updates',
  nintendo: 'Block Nintendo services',
} as const
