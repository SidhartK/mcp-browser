import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

const root = document.getElementById('root')
if (!root) {
  throw new Error('Missing #root element')
}

window.addEventListener('error', (event) => {
  console.error('[voyager] window error', event.error ?? event.message)
})

window.addEventListener('unhandledrejection', (event) => {
  console.error('[voyager] unhandledrejection', event.reason)
})

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
