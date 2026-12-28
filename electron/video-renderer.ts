import { BrowserWindow } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { VideoRenderInput, VideoRenderResult, VideoRenderer } from '../core/services/media-service';

export class ElectronCanvasVideoRenderer implements VideoRenderer {
  async render(input: VideoRenderInput): Promise<VideoRenderResult> {
    const audioDataUrl=input.audioPath?`data:${input.audioMimeType??'audio/mpeg'};base64,${(await fs.readFile(input.audioPath)).toString('base64')}`:null;
    const win = new BrowserWindow({
      show: false,
      width: 540,
      height: 960,
      webPreferences: {
        offscreen: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    try {
      await win.loadURL('about:blank');
      const payload = JSON.stringify({
        hook: input.hook,
        cta: input.cta,
        disclosure: input.disclosure,
        durationMs: input.durationMs,
        audioDataUrl,
      });
      const result = (await Promise.race([
        win.webContents.executeJavaScript(`(async()=>{
          const input=${payload};
          if(typeof MediaRecorder==='undefined')throw new Error('MediaRecorder indisponível');
          const canvas=document.createElement('canvas');
          canvas.width=540;canvas.height=960;document.body.appendChild(canvas);
          const context=canvas.getContext('2d');
          if(!context)throw new Error('Canvas 2D indisponível');
          const wrap=(text,maxWidth)=>{const words=String(text).split(/\\s+/),lines=[];let line='';for(const word of words){const next=line?line+' '+word:word;if(context.measureText(next).width>maxWidth&&line){lines.push(line);line=word}else line=next}if(line)lines.push(line);return lines};
          const draw=(progress)=>{
            const gradient=context.createLinearGradient(0,0,540,960);gradient.addColorStop(0,'#101827');gradient.addColorStop(1,'#20304a');context.fillStyle=gradient;context.fillRect(0,0,540,960);
            context.fillStyle='#c9f31d';context.beginPath();context.arc(460,110+Math.sin(progress*Math.PI*2)*18,96,0,Math.PI*2);context.fill();
            context.fillStyle='#ffffff';context.font='700 42px Arial';context.textBaseline='top';const hook=wrap(input.hook,430).slice(0,5);hook.forEach((line,index)=>context.fillText(line,55,210+index*54));
            context.fillStyle='#10bcd4';context.fillRect(55,535,Math.max(24,430*progress),8);
            context.fillStyle='#c9f31d';context.font='700 31px Arial';const cta=wrap(input.cta,430).slice(0,3);cta.forEach((line,index)=>context.fillText(line,55,590+index*40));
            context.fillStyle='#cbd5e1';context.font='18px Arial';const disclosure=wrap(input.disclosure,430).slice(0,5);disclosure.forEach((line,index)=>context.fillText(line,55,790+index*25));
            context.fillStyle='#ffffff';context.font='700 16px Arial';context.fillText('JUMPER',55,70);
          };
          draw(0);
          const stream=canvas.captureStream(24);let audio=null,audioContext=null;
          if(input.audioDataUrl){audio=new Audio(input.audioDataUrl);await new Promise((resolve,reject)=>{audio.oncanplaythrough=resolve;audio.onerror=()=>reject(new Error('Narração inválida'));audio.load()});audioContext=new AudioContext();const source=audioContext.createMediaElementSource(audio),destination=audioContext.createMediaStreamDestination();source.connect(destination);for(const track of destination.stream.getAudioTracks())stream.addTrack(track)}
          const types=input.audioDataUrl?['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm']:['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'],mimeType=types.find(type=>MediaRecorder.isTypeSupported(type))||'';
          const recorder=new MediaRecorder(stream,mimeType?{mimeType,videoBitsPerSecond:1800000}:{videoBitsPerSecond:1800000}),chunks=[];
          recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data)};
          const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=event=>reject(event.error||new Error('Falha do MediaRecorder'))});
          recorder.start(250);if(audio){audio.currentTime=0;await audio.play()}const started=performance.now();
          await new Promise(resolve=>{const frame=now=>{const progress=Math.min(1,(now-started)/input.durationMs);draw(progress);if(progress<1)requestAnimationFrame(frame);else resolve()};requestAnimationFrame(frame)});
          recorder.stop();await stopped;if(audio)audio.pause();if(audioContext)await audioContext.close();stream.getTracks().forEach(track=>track.stop());
          const blob=new Blob(chunks,{type:recorder.mimeType||'video/webm'}),bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
          return{base64:btoa(binary),mimeType:blob.type||'video/webm',durationMs:input.durationMs,bytes:bytes.length};
        })()`, true),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Tempo limite ao renderizar vídeo.')), 20_000)),
      ])) as { base64: string; mimeType: string; durationMs: number; bytes: number };

      await fs.mkdir(path.dirname(input.outputPath), { recursive: true });
      await fs.writeFile(input.outputPath, Buffer.from(result.base64, 'base64'));
      return {
        filePath: input.outputPath,
        mimeType: result.mimeType,
        durationMs: result.durationMs,
        bytes: result.bytes,
      };
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  }
}
