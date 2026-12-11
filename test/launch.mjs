import { chromium } from 'playwright'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function launch() {
  const options = { args: ['--enable-unsafe-swiftshader'] }
  if (existsSync(chromium.executablePath())) return chromium.launch(options)
  const folder = join(process.env.LOCALAPPDATA || '.', 'ms-playwright')
  const installed = existsSync(folder) && readdirSync(folder).find(name => name.startsWith('chromium_headless_shell-'))
  return chromium.launch(installed ? { ...options, executablePath: join(folder, installed, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe') } : options)
}
