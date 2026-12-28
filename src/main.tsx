import './services/desktopInit';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import SecondScreenApp from './components/SecondScreenApp';
import './styles/index.css';

// Fenêtre du second écran des thèmes RetroFE (V3) : ouverte par la
// commande `open_second_screen` avec `?window=marquee&theme=<nom>`.
const isSecondScreen = new URLSearchParams(window.location.search).get('window') === 'marquee';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isSecondScreen ? <SecondScreenApp /> : <App />}
  </React.StrictMode>
);
