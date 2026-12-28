import fs from 'node:fs';
import path from 'node:path';

export interface WindowBounds { width:number;height:number;x?:number;y?:number;maximized?:boolean }
export const DEFAULT_WINDOW_BOUNDS:WindowBounds={width:1440,height:900};

export function normalizeWindowBounds(value:unknown):WindowBounds{
  if(!value||typeof value!=='object')return DEFAULT_WINDOW_BOUNDS;
  const raw=value as Record<string,unknown>;
  const width=typeof raw.width==='number'&&raw.width>=1080&&raw.width<=7680?Math.round(raw.width):DEFAULT_WINDOW_BOUNDS.width;
  const height=typeof raw.height==='number'&&raw.height>=700&&raw.height<=4320?Math.round(raw.height):DEFAULT_WINDOW_BOUNDS.height;
  const x=typeof raw.x==='number'&&Number.isFinite(raw.x)?Math.round(raw.x):undefined;
  const y=typeof raw.y==='number'&&Number.isFinite(raw.y)?Math.round(raw.y):undefined;
  return{width,height,x,y,maximized:raw.maximized===true};
}

export class WindowStateStore{
  constructor(private readonly filePath:string){}
  load():WindowBounds{try{return normalizeWindowBounds(JSON.parse(fs.readFileSync(this.filePath,'utf8')))}catch{return DEFAULT_WINDOW_BOUNDS}}
  save(bounds:WindowBounds){fs.mkdirSync(path.dirname(this.filePath),{recursive:true});const temp=`${this.filePath}.tmp`;fs.writeFileSync(temp,JSON.stringify(normalizeWindowBounds(bounds)),'utf8');fs.renameSync(temp,this.filePath)}
}
