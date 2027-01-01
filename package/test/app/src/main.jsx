import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { App } from './App.jsx';
import { Places } from './Places.jsx';
createRoot(document.getElementById('root')).render(<StrictMode>{location.search === '?places' ? <Places /> : <App />}</StrictMode>);
