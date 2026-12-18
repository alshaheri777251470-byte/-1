import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AppErrorBoundary} from './components/ErrorBoundary';
import './index.css';
import {initPwaUpdateManager} from './utils/pwaUpdateManager';

initPwaUpdateManager();

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
