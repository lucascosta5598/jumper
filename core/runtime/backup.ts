import fs from 'node:fs/promises';
import path from 'node:path';
import type { Client } from '@libsql/client';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { checkIntegrity } from '../db/migrations';

const missing=(error:unknown)=>(error as NodeJS.ErrnoException).code==='ENOENT';
const transient=(error:unknown)=>['EBUSY','EPERM','EACCES'].includes((error as NodeJS.ErrnoException).code??'');

export class BackupManager{
  readonly pendingPath:string;
  constructor(private readonly dbPath:string){this.pendingPath=`${dbPath}.restore-pending`}

  async create(client:Client,targetPath:string){
    await client.execute('PRAGMA wal_checkpoint(TRUNCATE)');
    const integrity=await checkIntegrity(client);
    if(!integrity.ok)throw new Error('O banco ativo falhou na verificação de integridade. Backup cancelado.');
    await fs.mkdir(path.dirname(targetPath),{recursive:true});
    const temp=`${targetPath}.${process.pid}.tmp`;
    await fs.copyFile(this.dbPath,temp);
    await this.validate(temp);
    await this.replace(temp,targetPath,`${targetPath}.previous`,false);
    return targetPath;
  }

  async stageRestore(sourcePath:string){
    if(path.resolve(sourcePath)===path.resolve(this.dbPath))throw new Error('Selecione um backup diferente do banco ativo.');
    await this.validate(sourcePath);
    const temp=`${this.pendingPath}.${process.pid}.tmp`;
    await fs.copyFile(sourcePath,temp);
    await this.validate(temp);
    await this.replace(temp,this.pendingPath,`${this.pendingPath}.previous`,false);
    return{requiresRestart:true,message:'Backup validado. A restauração será aplicada com segurança no próximo início.'};
  }

  async applyPending(){
    try{await fs.access(this.pendingPath)}catch(error){if(missing(error))return false;throw error}
    await this.validate(this.pendingPath);
    const previous=`${this.dbPath}.before-restore`,moved:Array<{source:string;backup:string}>=[];
    for(const suffix of ['','-wal','-shm']){
      const source=`${this.dbPath}${suffix}`,backup=`${previous}${suffix}`;
      await fs.rm(backup,{force:true});
      try{await this.rename(source,backup);moved.push({source,backup})}catch(error){if(!missing(error))throw error}
    }
    try{
      await this.rename(this.pendingPath,this.dbPath);
      await this.validate(this.dbPath);
      return true;
    }catch(error){
      for(const suffix of ['','-wal','-shm'])await fs.rm(`${this.dbPath}${suffix}`,{force:true});
      for(const item of moved)await this.rename(item.backup,item.source);
      throw error;
    }
  }

  private async replace(staged:string,target:string,rollback:string,keepRollback:boolean){
    await fs.rm(rollback,{force:true});let moved=false;
    try{await this.rename(target,rollback);moved=true}catch(error){if(!missing(error))throw error}
    try{await this.rename(staged,target)}catch(error){if(moved)await this.rename(rollback,target);throw error}
    if(moved&&!keepRollback)await fs.rm(rollback,{force:true});
  }

  private async rename(source:string,target:string){for(let attempt=0;;attempt++){try{await fs.rename(source,target);return}catch(error){if(attempt>=19||!transient(error))throw error;await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)))}}}

  private async validate(filePath:string){
    const modulePath=createRequire(import.meta.url).resolve('libsql');
    const worker=new Worker(`const{parentPort,workerData}=require('node:worker_threads');const Database=require(workerData.modulePath);try{const database=new Database(workerData.filePath,{readonly:true,fileMustExist:true});let details;try{const rows=database.pragma('integrity_check');details=rows.flatMap(row=>Object.values(row).map(String))}finally{database.close()}parentPort.postMessage({ok:details.length===1&&String(details[0]).toLowerCase()==='ok',details})}catch(error){parentPort.postMessage({ok:false,details:[error instanceof Error?error.message:String(error)]})}`,{eval:true,workerData:{filePath,modulePath}});
    const result=await new Promise<{ok:boolean;details:string[]}>((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code!==0)reject(new Error(`Validador SQLite encerrou com código ${code}`))})});
    await worker.terminate();
    if(!result.ok)throw new Error(`Backup SQLite inválido: ${result.details.join(', ')}`);
  }
}
