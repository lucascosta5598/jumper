import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../core/db/database';
import { BackupManager } from '../core/runtime/backup';
import { ProfileService } from '../core/services/profile-service';

const dirs:string[]=[];
afterEach(async()=>{await new Promise(resolve=>setTimeout(resolve,100));for(const dir of dirs.splice(0)){try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}});
const modulePath=createRequire(import.meta.url).resolve('libsql');
async function isolated<T>(source:string,workerData:Record<string,unknown>){const worker=new Worker(source,{eval:true,workerData:{...workerData,modulePath}});const result=await new Promise<T>((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject)});await worker.terminate();return result}
const createMarker=(filePath:string,value:string)=>isolated<boolean>(`const{parentPort,workerData}=require('node:worker_threads'),Database=require(workerData.modulePath),db=new Database(workerData.filePath);try{db.exec('CREATE TABLE marker(value TEXT); INSERT INTO marker VALUES (\\''+workerData.value.replaceAll('\\'','\\'\\'')+'\\')')}finally{db.close()}parentPort.postMessage(true)`,{filePath,value});
const readMarker=(filePath:string)=>isolated<string>(`const{parentPort,workerData}=require('node:worker_threads'),Database=require(workerData.modulePath),db=new Database(workerData.filePath,{readonly:true,fileMustExist:true});let value;try{value=db.prepare('SELECT value FROM marker').get().value}finally{db.close()}parentPort.postMessage(value)`,{filePath});

describe('backup e restauração',()=>{
  it('substitui o SQLite existente no Windows e preserva rollback',async()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jumper-backup-'));dirs.push(dir);const dbPath=path.join(dir,'jumper.db'),backupPath=path.join(dir,'baseline.db'),manager=new BackupManager(dbPath);await createMarker(dbPath,'novo');await createMarker(backupPath,'backup');await manager.stageRestore(backupPath);expect(await manager.applyPending()).toBe(true);expect(await readMarker(dbPath)).toBe('backup');expect(await readMarker(`${dbPath}.before-restore`)).toBe('novo');
  });

  it('sobrescreve um arquivo de backup existente sem deixar temporário',async()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jumper-backup-'));dirs.push(dir);const dbPath=path.join(dir,'jumper.db'),target=path.join(dir,'backup.db'),opened=await openDatabase(dbPath),profiles=new ProfileService(opened.db),manager=new BackupManager(dbPath);await profiles.ensureDefault();await manager.create(opened.client,target);const first=fs.statSync(target).size;await profiles.create({name:'Segundo perfil',country:'BR',language:'pt-BR',currency:'BRL',timezone:'America/Sao_Paulo',mode:'ASSISTED'});await manager.create(opened.client,target);expect(fs.statSync(target).size).toBeGreaterThanOrEqual(first);expect(fs.existsSync(`${target}.previous`)).toBe(false);opened.client.close();
  });
});
