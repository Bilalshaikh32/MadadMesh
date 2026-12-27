import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Only local development. Production uses the packaged Worker directly.
const backendPort=Number(process.env.MADADMESH_VITE_BACKEND_PORT||6287);
if(!Number.isInteger(backendPort)||backendPort<1024||backendPort>65535)throw Error('Invalid local Worker port.');
const backendOrigin='http://localhost:'+backendPort;
export default defineConfig({
 plugins:[react(),tailwindcss()],
 server:{
  host:'127.0.0.1',port:5174,strictPort:true,
  fs:{deny:['.env','.env.*','*.{crt,pem,key,sqlite,sqlite3,db}','**/.git/**','**/.local-run/**','**/.data/**','**/local-configuration.json','**/dist/server/**','**/dist/drizzle/**']},
  proxy:{'/api':{target:'http://127.0.0.1:'+backendPort,changeOrigin:false,configure(proxy){
   proxy.on('proxyReq',(proxyReq,req)=>{
    const host=req.headers.host||'';
    // Map only the original local Vite Origin, never a missing or foreign Origin.
    // This keeps the Worker's same-origin checks meaningful during local HMR.
    const local=/^(localhost|127\.0\.0\.1):[0-9]+$/.test(host);
    proxyReq.setHeader('Host','localhost:'+backendPort);
    if(local&&req.headers.origin==='http://'+host)proxyReq.setHeader('Origin',backendOrigin);
   });
  }}}
 },
 build:{sourcemap:false,assetsDir:'assets'}
});
