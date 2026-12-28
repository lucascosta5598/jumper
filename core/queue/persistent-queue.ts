import type { JobStatus, QueueJob } from '../domain/types';

export interface QueueStore{
  enqueue(profileId:string,type:string,payload:string,runAt:string,maxAttempts:number):Promise<string>;
  claim(now:string):Promise<QueueJob|null>;
  finish(id:string,status:JobStatus,error?:string,nextRunAt?:string):Promise<void>;
  recoverStale(cutoff:string,now:string):Promise<number>;
}
export type QueueHandler=(payload:unknown,job:QueueJob)=>Promise<void>;

export class PersistentQueue{
  constructor(private readonly store:QueueStore,private readonly handlers:Record<string,QueueHandler>={}){}
  register(type:string,handler:QueueHandler){this.handlers[type]=handler}
  async add(profileId:string,type:string,payload:unknown,runAt=new Date(),maxAttempts=3){const serialized=JSON.stringify(payload);if(serialized.length>250_000)throw new Error('Payload da tarefa excede 250 KB.');return this.store.enqueue(profileId,type,serialized,runAt.toISOString(),Math.min(10,Math.max(1,maxAttempts)))}
  async processOne(){
    const job=await this.store.claim(new Date().toISOString());if(!job)return false;
    try{const handler=this.handlers[job.type];if(!handler)throw new Error(`Handler ausente: ${job.type}`);await handler(JSON.parse(job.payload),job);await this.store.finish(job.id,'COMPLETED')}
    catch(error){const dead=job.attempts>=job.maxAttempts,delay=Math.min(300_000,1000*2**Math.max(0,job.attempts-1));await this.store.finish(job.id,dead?'DEAD':'FAILED',this.safeError(error),dead?undefined:new Date(Date.now()+delay).toISOString())}
    return true;
  }
  async recover(staleAfterMs=120_000){return this.store.recoverStale(new Date(Date.now()-staleAfterMs).toISOString(),new Date().toISOString())}
  private safeError(error:unknown){const value=error instanceof Error?error.message:'Falha desconhecida';return value.replace(/(authorization|credential|secret|token|password)[^;]*/gi,'[dado protegido]').slice(0,1000)}
}

export class QueueWorker{
  private timer:ReturnType<typeof setInterval>|null=null;private running=false;
  constructor(private readonly queue:PersistentQueue,private readonly intervalMs=1500,private readonly batchSize=5,private readonly onError?:(error:unknown)=>void){}
  async start(){if(this.timer)return;await this.queue.recover();this.timer=setInterval(()=>void this.tick(),this.intervalMs);await this.tick()}
  stop(){if(this.timer)clearInterval(this.timer);this.timer=null}
  async tick(){if(this.running)return;this.running=true;try{for(let index=0;index<this.batchSize;index++)if(!await this.queue.processOne())break}catch(error){this.onError?.(error)}finally{this.running=false}}
}
