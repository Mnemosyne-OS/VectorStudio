import React from 'react';
import ReactDOM from 'react-dom/client';
import { onHostConfig } from '@mnemosyne_os/cartridge-sdk';
import App from './App';
import './ui/theme.css';

// Inside a Mnemosyne OS window, keep the root transparent so the host theme paints the ground (style-cartouche §0).
if (window.parent !== window) document.documentElement.classList.add('in-host');

onHostConfig();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
