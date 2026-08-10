export function getVoyager() {
  if (!window.voyager) {
    throw new Error(
      'Voyager preload bridge missing — check that src/preload loaded (contextIsolation + preload path).'
    )
  }
  return window.voyager
}

export function hasVoyagerBridge(): boolean {
  return Boolean(window.voyager)
}

export function normalizeUrl(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return 'about:blank'
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('about:') || trimmed.startsWith('file:')) return trimmed
  if (trimmed.includes(' ') || !trimmed.includes('.')) {
    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`
  }
  return `https://${trimmed}`
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}
