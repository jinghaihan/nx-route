export type Mode = 'download' | 'updates' | 'nintendo'

export interface ConfigOptions {
  host?: string
  port?: number
  proxyPort?: number
}

export interface Options extends ConfigOptions {
  port: number
}

export interface ProxyEvent {
  action: 'allowed' | 'blocked' | 'error'
  hostname: string
  message?: string
}

export interface ProxyOptions {
  mode: Mode
  upstreamPort?: number
  onEvent?: (event: ProxyEvent) => void
  timeout?: number
}
