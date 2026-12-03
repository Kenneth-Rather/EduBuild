// From the Vite React template

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Poppins, served with the site (not from Google): regular, medium, semibold, bold.
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/600.css'
import '@fontsource/poppins/700.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
