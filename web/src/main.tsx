import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@ibm/plex-sans/css/ibm-plex-sans-default.css';
import '@ibm/plex-mono/css/ibm-plex-mono-default.css';
import App from './App';
import './styles.scss';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
