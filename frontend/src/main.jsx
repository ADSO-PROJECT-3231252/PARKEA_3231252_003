import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { wakeUpApi } from './services/api'
import { markDisplayFontReady, markHeaderFontReady } from './utils/displayFont'

// #385: the API sleeps when nobody visits; wake it up as the app opens
wakeUpApi()

// #506: wait for both weights of Barlow Condensed
markDisplayFontReady()

markHeaderFontReady()

createRoot(document.getElementById('root')).render(
    <StrictMode>
        <App />
    </StrictMode>,
)
