import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseLocalIntake} from './intake.js';
import {parseGeminiIntake} from './gemini-handler.js';
const root=resolve('.');
const assets={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/engine.js':'engine.js','/intake.js':'intake.js','/styles.css':'styles.css'};
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));}
export async function handle(req,res){const path=new URL(req.url,'http://localhost').pathname;if(path==='/api/intake/status'&&req.method==='GET')return json(res,200,{geminiConfigured:!!process.env.GEMINI_API_KEY});
if(path==='/api/intake'&&req.method==='POST'){try{let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>2000)return json(res,413,{error:'Input too long.'});chunks.push(chunk)}const {text}=JSON.parse(Buffer.concat(chunks).toString());if(typeof text!=='string'||!text.trim()||text.length>400)return json(res,400,{error:'Enter 1–400 characters.'});let parsed;if(process.env.GEMINI_API_KEY){try{parsed=await parseGeminiIntake(text)}catch{parsed={...parseLocalIntake(text),source:'local',notice:'Gemini unavailable; used local rules.'}}}else parsed=parseLocalIntake(text);return json(res,200,parsed)}catch{return json(res,400,{error:'Invalid request.'})}}
const file=assets[path];if(!file||req.method!=='GET'){res.writeHead(404);return res.end('Not found');}
try{const content=await readFile(resolve(root,file));res.writeHead(200,{'Content-Type':mime[file.split('.').pop()],'X-Content-Type-Options':'nosniff'});res.end(content)}catch{res.writeHead(404);res.end('Not found');}}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname)http.createServer(handle).listen(Number(process.env.PORT)||5173,'0.0.0.0',()=>console.log('MadadMesh ready: http://localhost:5173'));
