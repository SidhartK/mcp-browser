import { BrowserWindow } from 'electron'

let win: BrowserWindow | null = null

export function setMainWindow(next: BrowserWindow | null): void {
  win = next
}

export function getMainWindow(): BrowserWindow | null {
  if (win && !win.isDestroyed()) return win
  const fallback = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
  if (fallback && !fallback.isDestroyed()) {
    win = fallback
    return win
  }
  return null
}

export function sendToRenderer(channel: string, payload: unknown): void {
  const target = getMainWindow()
  if (!target) {
    console.warn(`[voyager] drop ${channel}: no main window`)
    return
  }
  target.webContents.send(channel, payload)
}
