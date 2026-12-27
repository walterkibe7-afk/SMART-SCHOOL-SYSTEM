import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {logError, startErrorLogging} from './logger';
import './index.css';

startErrorLogging();

// React reports rendering errors here instead of to window "error" listeners.
const report = (error: unknown) => {
  console.error(error);
  logError('render_error', error);
};

createRoot(document.getElementById('root')!, {
  onUncaughtError: report,
  onCaughtError: report,
}).render(<App />);
