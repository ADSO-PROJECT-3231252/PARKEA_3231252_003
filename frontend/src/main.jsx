import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { wakeUpApi } from './services/api'

// #385: the API sleeps when nobody visits; wake it up as the app opens
wakeUpApi()

createRoot(document.getElementById('root')).render(
    <StrictMode>
        <App />
    </StrictMode>,
)
