import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ElectronCanvasVideoRenderer } from '../electron/video-renderer';

app.disableHardwareAcceleration();

async function createTone(filePath:string,durationMs:number){
  const sampleRate=48_000,samples=Math.round(sampleRate*durationMs/1000),dataSize=samples*2,buffer=Buffer.alloc(44+dataSize);
  buffer.write('RIFF',0);buffer.writeUInt32LE(36+dataSize,4);buffer.write('WAVE',8);buffer.write('fmt ',12);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(sampleRate,24);buffer.writeUInt32LE(sampleRate*2,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(dataSize,40);
  for(let index=0;index<samples;index++)buffer.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*index/sampleRate)*5000),44+index*2);
  await fs.writeFile(filePath,buffer);
}

app.whenReady().then(async () => {
  const outputPath = path.resolve(process.argv[2] ?? 'work/video-renderer-smoke/output.webm');
  try {
    const audioPath=path.join(path.dirname(outputPath),'probe.wav');await fs.mkdir(path.dirname(outputPath),{recursive:true});await createTone(audioPath,1500);
    const result = await new ElectronCanvasVideoRenderer().render({
      hook: 'Oferta verificada para facilitar sua rotina',
      cta: 'Confira o preço e a disponibilidade no link',
      disclosure: 'Publicidade. Posso receber comissão por compras feitas pelo link.',
      outputPath,
      durationMs: 2000,
      audioPath,
      audioMimeType:'audio/wav',
    });
    await fs.writeFile(`${outputPath}.json`, JSON.stringify(result, null, 2), 'utf8');
    console.log(`VIDEO_SMOKE_OK ${result.bytes} bytes`);
    app.exit(0);
  } catch (error) {
    console.error('VIDEO_SMOKE_FAILED', error);
    app.exit(1);
  }
});
