import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({plugins:[react(),tailwindcss()],server:{host:'127.0.0.1',port:5174,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:5173',changeOrigin:false},'/live':{target:'http://127.0.0.1:5173',changeOrigin:false},'/sandbox':{target:'http://127.0.0.1:5173',changeOrigin:false},'/app.js':{target:'http://127.0.0.1:5173',changeOrigin:false},'/engine.js':{target:'http://127.0.0.1:5173',changeOrigin:false},'/intake.js':{target:'http://127.0.0.1:5173',changeOrigin:false},'/styles.css':{target:'http://127.0.0.1:5173',changeOrigin:false}}},build:{sourcemap:false,assetsDir:'assets'}});
