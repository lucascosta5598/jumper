import type { IntegrationState, Profile } from '../domain/profile';
import type { MinerRule, QueueJob } from '../domain/types';

interface ProfilesSource{list():Promise<Profile[]>;integrations(profileId:string):Promise<IntegrationState[]>}
interface RulesSource{listRules(profileId:string):Promise<MinerRule[]>}
interface QueueSource{add(profileId:string,type:string,payload:unknown,runAt?:Date,maxAttempts?:number):Promise<string>}
interface ActiveJobsSource{listActive(profileId:string,type:string):Promise<QueueJob[]>}

export class MinerScheduler{
  constructor(private readonly profiles:ProfilesSource,private readonly rules:RulesSource,private readonly queue:QueueSource,private readonly jobs:ActiveJobsSource,private readonly intervalMs=6*60*60*1000){}
  async tick(now=new Date()){
    let enqueued=0;
    for(const profile of await this.profiles.list()){
      const shopee=(await this.profiles.integrations(profile.id)).find(item=>item.integration==='shopee');
      if(shopee?.status!=='CONNECTED')continue;
      const active=await this.jobs.listActive(profile.id,'MINER_RUN'),activeRules=new Set(active.flatMap(job=>{try{const payload=JSON.parse(job.payload) as{ruleId?:unknown};return typeof payload.ruleId==='string'?[payload.ruleId]:[]}catch{return[]}}));
      for(const rule of await this.rules.listRules(profile.id)){
        if(!rule.enabled||activeRules.has(rule.id))continue;
        const last=rule.lastRunAt?new Date(rule.lastRunAt).getTime():0;
        if(last&&now.getTime()-last<this.intervalMs)continue;
        await this.queue.add(profile.id,'MINER_RUN',{profileId:profile.id,ruleId:rule.id,scheduled:true},now);activeRules.add(rule.id);enqueued++;
      }
    }
    return enqueued;
  }
}
