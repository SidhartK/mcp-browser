import type { VoyagerApi } from '../preload/index'

declare global {
  interface Window {
    voyager: VoyagerApi
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string
          partition?: string
          webpreferences?: string
        },
        HTMLElement
      >
    }
  }
}

export {}
