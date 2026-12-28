import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, lt, lte } from 'drizzle-orm';
import type { JumperDb } from '../db/database';
import { jobs } from '../db/schema';
import type { JobStatus, QueueJob } from '../domain/types';
import type { QueueStore } from './persistent-queue';

export class SqliteQueueStore implements QueueStore{
  constructor(private readonly db:JumperDb){}
  async enqueue(profileId:string,type:string,payload:string,runAt:string,maxAttempts:number){const id=randomUUID(),t=new Date().toISOString();await this.db.insert(jobs).values({id,profileId,type,payload,status:'PENDING',attempts:0,maxAttempts,runAt,lockedAt:null,completedAt:null,lastError:null,createdAt:t,updatedAt:t});return id}
  async claim(now:string):Promise<QueueJob|null>{return this.db.transaction(async tx=>{const candidate=(await tx.select().from(jobs).where(and(inArray(jobs.status,['PENDING','FAILED']),lte(jobs.runAt,now))).orderBy(asc(jobs.runAt),asc(jobs.createdAt)).limit(1))[0];if(!candidate)return null;const attempts=candidate.attempts+1;await tx.update(jobs).set({status:'RUNNING',attempts,lockedAt:now,lastError:null,updatedAt:now}).where(and(eq(jobs.id,candidate.id),inArray(jobs.status,['PENDING','FAILED'])));return{...candidate,status:'RUNNING',attempts,lockedAt:now,lastError:null,updatedAt:now} as QueueJob})}
  async finish(id:string,status:JobStatus,error?:string,nextRunAt?:string){const t=new Date().toISOString(),terminal=['COMPLETED','DEAD','CANCELLED'].includes(status);await this.db.update(jobs).set({status,lastError:error??null,runAt:nextRunAt??t,lockedAt:null,completedAt:terminal?t:null,updatedAt:t}).where(eq(jobs.id,id))}
  async recoverStale(cutoff:string,now:string){const stale=await this.db.select({id:jobs.id}).from(jobs).where(and(eq(jobs.status,'RUNNING'),lt(jobs.lockedAt,cutoff)));for(const job of stale)await this.db.update(jobs).set({status:'FAILED',runAt:now,lockedAt:null,lastError:'Tarefa recuperada após interrupção do aplicativo.',updatedAt:now}).where(eq(jobs.id,job.id));return stale.length}
  async list(profileId:string,limit=100):Promise<QueueJob[]>{return await this.db.select().from(jobs).where(eq(jobs.profileId,profileId)).orderBy(asc(jobs.runAt)).limit(Math.min(200,Math.max(1,limit))) as QueueJob[]}
  async listActive(profileId:string,type:string):Promise<QueueJob[]>{return await this.db.select().from(jobs).where(and(eq(jobs.profileId,profileId),eq(jobs.type,type),inArray(jobs.status,['PENDING','RUNNING','FAILED']))) as QueueJob[]}
  async cancel(profileId:string,id:string){const job=await this.requireOwned(profileId,id);if(['COMPLETED','DEAD'].includes(job.status))throw new Error('Tarefa finalizada não pode ser cancelada.');await this.finish(id,'CANCELLED');return{id,status:'CANCELLED' as const}}
  async retry(profileId:string,id:string){const job=await this.requireOwned(profileId,id);if(!['FAILED','DEAD','CANCELLED'].includes(job.status))throw new Error('Somente tarefas falhas, mortas ou canceladas podem ser reenfileiradas.');const t=new Date().toISOString();await this.db.update(jobs).set({status:'PENDING',attempts:0,runAt:t,lockedAt:null,completedAt:null,lastError:null,updatedAt:t}).where(eq(jobs.id,id));return{id,status:'PENDING' as const}}
  private async requireOwned(profileId:string,id:string){const job=(await this.db.select().from(jobs).where(and(eq(jobs.id,id),eq(jobs.profileId,profileId))).limit(1))[0];if(!job)throw new Error('Tarefa não encontrada neste perfil.');return job}
}
