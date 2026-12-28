import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { JumperDb } from '../db/database';
import { auditLogs, minerRunItems, minerRuns, minerRules } from '../db/schema';
import type { MinerRule, Product } from '../domain/types';
import { calculateJumperScore } from '../engines/score';
import type { ProductService } from './product-service';
import type { MarketplaceService } from './marketplace-service';

const optionalNumber=(max:number)=>z.preprocess(value=>value===''||value===null||value===undefined?null:Number(value),z.number().finite().min(0).max(max).nullable());
const optionalInteger=z.preprocess(value=>value===''||value===null||value===undefined?null:Number(value),z.number().int().nonnegative().nullable());
export const minerRuleInputSchema=z.object({
  name:z.string().trim().min(3).max(100),
  query:z.string().trim().min(2).max(120),
  enabled:z.boolean().default(true),
  minScore:z.coerce.number().min(0).max(100).default(50),
  minCommissionRate:optionalNumber(100).default(null),
  minRating:optionalNumber(5).default(null),
  minSoldCount:optionalInteger.default(null),
  maxPrice:optionalNumber(1_000_000).default(null),
  requiredStock:z.boolean().default(false),
  autoApprove:z.boolean().default(false),
  maxResults:z.coerce.number().int().min(1).max(50).default(20)
});
export type MinerRuleInput=z.infer<typeof minerRuleInputSchema>;
type MarketplaceSearch=Pick<MarketplaceService,'searchShopee'>;

export class MinerService{
  constructor(private readonly db:JumperDb,private readonly marketplace:MarketplaceSearch,private readonly products:ProductService){}

  async listRules(profileId:string):Promise<MinerRule[]>{return await this.db.select().from(minerRules).where(eq(minerRules.profileId,profileId)).orderBy(desc(minerRules.updatedAt)) as MinerRule[]}

  async createRule(profileId:string,raw:unknown):Promise<MinerRule>{
    const input=minerRuleInputSchema.parse(raw),t=new Date().toISOString();
    const rule:MinerRule={id:randomUUID(),profileId,marketplace:'shopee',...input,lastRunAt:null,createdAt:t,updatedAt:t};
    await this.db.insert(minerRules).values(rule);
    await this.audit(profileId,'MINER_RULE_CREATED','miner_rule',rule.id,{query:rule.query});
    return rule;
  }

  async updateRule(profileId:string,id:string,raw:unknown):Promise<MinerRule>{
    const current=await this.requireRule(profileId,id),input=minerRuleInputSchema.partial().parse(raw),updatedAt=new Date().toISOString();
    await this.db.update(minerRules).set({...input,updatedAt}).where(and(eq(minerRules.id,id),eq(minerRules.profileId,profileId)));
    await this.audit(profileId,'MINER_RULE_UPDATED','miner_rule',id,{fields:Object.keys(input)});
    return{...current,...input,updatedAt} as MinerRule;
  }

  async listRuns(profileId:string,limit=30){return this.db.select().from(minerRuns).where(eq(minerRuns.profileId,profileId)).orderBy(desc(minerRuns.startedAt)).limit(Math.min(100,Math.max(1,limit)))}
  async runItems(profileId:string,runId:string){const run=(await this.db.select().from(minerRuns).where(and(eq(minerRuns.id,runId),eq(minerRuns.profileId,profileId))).limit(1))[0];if(!run)throw new Error('Execução não encontrada neste perfil.');return this.db.select().from(minerRunItems).where(eq(minerRunItems.runId,runId)).orderBy(desc(minerRunItems.createdAt))}

  async run(profileId:string,ruleId:string){
    const rule=await this.requireRule(profileId,ruleId),startedAt=new Date().toISOString(),runId=randomUUID();
    await this.db.insert(minerRuns).values({id:runId,ruleId,profileId,status:'RUNNING',startedAt,completedAt:null,found:0,accepted:0,rejected:0,error:null,summary:{query:rule.query},createdAt:startedAt,updatedAt:startedAt});
    try{
      const candidates=await this.marketplace.searchShopee(profileId,rule.query);
      const ranked=candidates.map(product=>({product,score:calculateJumperScore(product).score})).sort((a,b)=>b.score-a.score);
      let accepted=0,rejected=0;
      for(const candidate of ranked){
        const reasons=this.rejectReasons(candidate.product,candidate.score,rule);
        if(!reasons.length&&accepted>=rule.maxResults)reasons.push('Limite de resultados da regra atingido');
        let productId:string|null=null,decision:'ACCEPTED'|'REJECTED'='REJECTED';
        if(!reasons.length){
          const saved=await this.products.upsert(candidate.product,profileId);productId=saved.product.id;decision='ACCEPTED';accepted++;
          if(rule.autoApprove)await this.products.setStatus(productId,'APPROVED',profileId);
        }else rejected++;
        await this.db.insert(minerRunItems).values({id:randomUUID(),runId,productId,decision,reasons,score:candidate.score,createdAt:new Date().toISOString()});
      }
      const completedAt=new Date().toISOString(),summary={query:rule.query,autoApprove:rule.autoApprove,maxResults:rule.maxResults};
      await this.db.transaction(async tx=>{await tx.update(minerRuns).set({status:'COMPLETED',completedAt,found:candidates.length,accepted,rejected,error:null,summary,updatedAt:completedAt}).where(eq(minerRuns.id,runId));await tx.update(minerRules).set({lastRunAt:completedAt,updatedAt:completedAt}).where(eq(minerRules.id,ruleId))});
      await this.audit(profileId,'MINER_RUN_COMPLETED','miner_run',runId,{ruleId,found:candidates.length,accepted,rejected});
      return(await this.db.select().from(minerRuns).where(eq(minerRuns.id,runId)).limit(1))[0];
    }catch(error){
      const completedAt=new Date().toISOString(),message=this.safeError(error);
      await this.db.transaction(async tx=>{await tx.update(minerRuns).set({status:'FAILED',completedAt,error:message,updatedAt:completedAt}).where(eq(minerRuns.id,runId));await tx.update(minerRules).set({lastRunAt:completedAt,updatedAt:completedAt}).where(eq(minerRules.id,ruleId))});
      await this.audit(profileId,'MINER_RUN_FAILED','miner_run',runId,{ruleId,error:message});
      throw new Error(`Minerador não concluiu: ${message}`);
    }
  }

  private rejectReasons(product:Product,score:number,rule:MinerRule){
    const reasons:string[]=[];
    if(score<rule.minScore)reasons.push(`Jumper Score abaixo de ${rule.minScore}`);
    if(rule.minCommissionRate!==null&&(product.commissionRate===null||product.commissionRate<rule.minCommissionRate))reasons.push(`Comissão abaixo de ${rule.minCommissionRate}%`);
    if(rule.minRating!==null&&(product.rating===null||product.rating<rule.minRating))reasons.push(`Avaliação abaixo de ${rule.minRating}`);
    if(rule.minSoldCount!==null&&(product.soldCount===null||product.soldCount<rule.minSoldCount))reasons.push(`Vendas abaixo de ${rule.minSoldCount}`);
    if(rule.maxPrice!==null&&(product.price===null||product.price>rule.maxPrice))reasons.push(`Preço acima de R$ ${rule.maxPrice}`);
    if(rule.requiredStock&&(product.stock===null||product.stock<=0))reasons.push('Estoque positivo não confirmado');
    return reasons;
  }

  private async requireRule(profileId:string,id:string){const rule=(await this.db.select().from(minerRules).where(and(eq(minerRules.id,id),eq(minerRules.profileId,profileId))).limit(1))[0];if(!rule)throw new Error('Regra do minerador não encontrada neste perfil.');return rule as MinerRule}
  private safeError(error:unknown){const raw=error instanceof Error?error.message:'Falha desconhecida';return raw.replace(/(authorization|credential|secret|token)[^;]*/gi,'[dado protegido]').slice(0,500)}
  private async audit(profileId:string,action:string,entityType:string,entityId:string,metadata:Record<string,unknown>){await this.db.insert(auditLogs).values({id:randomUUID(),action,entityType,entityId,actorId:profileId,metadata:{...metadata,profileId},createdAt:new Date().toISOString()})}
}
