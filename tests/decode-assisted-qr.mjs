// Test-only independent decode of the locally-rendered PNG.
import { createRequire } from 'node:module';
const require=createRequire(new URL('../ui/package.json',import.meta.url));
const {PNG}=require('pngjs');
const jsQR=require('jsqr');
const parts=[];for await(const chunk of process.stdin)parts.push(chunk);
const png=PNG.sync.read(Buffer.from(Buffer.concat(parts).toString().split(',')[1],'base64'));
const decoded=jsQR(Uint8ClampedArray.from(png.data),png.width,png.height);
if(!decoded?.data)process.exit(1);
process.stdout.write(decoded.data);
