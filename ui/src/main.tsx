import React from 'react';
import {createRoot} from 'react-dom/client';
import {MotionConfig} from 'motion/react';
import {Toaster} from 'sonner';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
      <Toaster
        position="bottom-right"
        closeButton
        toastOptions={{
          style: {
            background: '#0f1f2e',
            color: '#f6f4ee',
            border: '1px solid rgba(123, 208, 212, 0.25)',
            fontFamily: "Aptos, Inter, 'Segoe UI', system-ui, sans-serif",
            fontSize: '13.5px'
          }
        }}
      />
    </MotionConfig>
  </React.StrictMode>
);
