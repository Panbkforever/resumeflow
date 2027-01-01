import {build} from 'esbuild';
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
const dest=new URL('../extension/dist/',import.meta.url);
await mkdir(dest,{recursive:true});
for(const file of ['manifest.json','panel.html']) await copyFile(new URL('../extension/'+file,import.meta.url),new URL(file,dest));
await build({entryPoints:['extension/src/background.ts','extension/src/content.ts','extension/src/panel.tsx'],outdir:'extension/dist',bundle:true,format:'iife',target:'chrome116',minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
await copyFile(new URL('../extension/src/panel.css',import.meta.url),new URL('panel.css',dest));
// Small locally generated geometric icons. No remote assets or runtime dependencies.
function crc32(b){let c=0xffffffff;for(const byte of b){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function chunk(name,data){const type=Buffer.from(name),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([size,type,data,crc]);}
for(const size of [16,48,128]){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){for(let x=0;x<size;x++){const i=y*(size*4+1)+1+x*4;const fx=x/size,fy=y/size;const mark=fx>.27&&fx<.39&&fy>.24&&fy<.78||fy>.24&&fy<.36&&fx>.27&&fx<.74||fy>.46&&fy<.57&&fx>.27&&fx<.65;raw.set(mark?[203,237,160,255]:[23,87,68,255],i);}}const header=Buffer.alloc(13);header.writeUInt32BE(size,0);header.writeUInt32BE(size,4);header[8]=8;header[9]=6;await writeFile(new URL(`icon${size}.png`,dest),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));}
console.log('Extension built → extension/dist');
