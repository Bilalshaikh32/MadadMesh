import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import {captureAssistedLink} from './assistedLink';
import {initializeLocale,LanguageSwitch} from './i18n';
import './styles/base.css';

captureAssistedLink();
void initializeLocale().catch(()=>{}).then(()=>createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageSwitch />
    <App />
  </React.StrictMode>,
));
