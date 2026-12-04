import { createRoot } from 'react-dom/client';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-800.css';
import './index.css';
import App from './App.tsx';

// No StrictMode: it would double-mount the WebGL game in dev.
createRoot(document.getElementById('root')!).render(<App />);
