import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App.tsx';
import { AuthProvider } from './components/auth/AuthContext.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import './index.css';
import './theme.css';
import './blue-ui.css';
import './modern-ui.css';
import './redesign.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary><AuthProvider><BrowserRouter><App /></BrowserRouter></AuthProvider></AppErrorBoundary>
  </StrictMode>,
);
