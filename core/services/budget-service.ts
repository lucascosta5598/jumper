import { and, eq, gte, ne } from 'drizzle-orm';
import type { JumperDb } from '../db/database';
import { campaigns, financialEvents, profileSettings, profiles } from '../db/schema';

const generationKinds=new Set(['COST_AI','COST_VOICE','COST_VIDEO']);
const sum=(rows:Array<{amount:number}>)=>rows.reduce((total,row)=>total+row.amount,0);
const remaining=(limit:number|null,spent:number)=>limit===null?null:Math.max(0,limit-spent);
export interface BudgetSnapshot{currency:string;monthlyLimit:number|null;monthlySpent:number;monthlyRemaining:number|null;campaignId:string|null;campaignLimit:number|null;campaignSpent:number;campaignRemaining:number|null;generationLimit:number|null;generationSpent:number;generationRemaining:number|null;dailyLimit:number|null;dailySpent:number;dailyRemaining:number|null;checkedAt:string}

export class BudgetService{
  constructor(private readonly db:JumperDb){}
  async snapshot(profileId:string,campaignId?:string|null):Promise<BudgetSnapshot>{
    const checkedAt=new Date().toISOString(),monthStart=`${checkedAt.slice(0,7)}-01T00:00:00.000Z`,dayStart=`${checkedAt.slice(0,10)}T00:00:00.000Z`;
    const profile=(await this.db.select().from(profiles).where(eq(profiles.id,profileId)).limit(1))[0];if(!profile)throw new Error('Perfil não encontrado para verificar orçamento.');
    const setting=(await this.db.select().from(profileSettings).where(and(eq(profileSettings.profileId,profileId),eq(profileSettings.key,'budget.monthly'))).limit(1))[0],monthlyLimit=typeof setting?.value==='number'&&Number.isFinite(setting.value)?Math.max(0,setting.value):null;
    const rows=await this.db.select({amount:financialEvents.amount,kind:financialEvents.kind,campaignId:financialEvents.campaignId,occurredAt:financialEvents.occurredAt}).from(financialEvents).where(and(eq(financialEvents.profileId,profileId),eq(financialEvents.status,'CONFIRMED'),eq(financialEvents.currency,profile.currency),gte(financialEvents.occurredAt,monthStart),ne(financialEvents.provider,'demo')));
    const costs=rows.filter(row=>row.kind.startsWith('COST_')),monthlySpent=sum(costs),campaign=campaignId?(await this.db.select().from(campaigns).where(and(eq(campaigns.id,campaignId),eq(campaigns.profileId,profileId))).limit(1))[0]:undefined;
    if(campaignId&&!campaign)throw new Error('Campanha não pertence ao perfil para verificar orçamento.');
    const campaignCosts=campaign?costs.filter(row=>row.campaignId===campaign.id):[],campaignSpent=sum(campaignCosts),generationSpent=sum(campaignCosts.filter(row=>generationKinds.has(row.kind))),dailySpent=sum(campaignCosts.filter(row=>row.occurredAt>=dayStart));
    const campaignLimit=campaign&&campaign.contentBudget>0?campaign.contentBudget:null,generationLimit=campaign&&campaign.generationBudget>0?campaign.generationBudget:null,dailyLimit=campaign?.dailyBudget??null;
    return{currency:profile.currency,monthlyLimit,monthlySpent,monthlyRemaining:remaining(monthlyLimit,monthlySpent),campaignId:campaign?.id??null,campaignLimit,campaignSpent,campaignRemaining:remaining(campaignLimit,campaignSpent),generationLimit,generationSpent,generationRemaining:remaining(generationLimit,generationSpent),dailyLimit,dailySpent,dailyRemaining:remaining(dailyLimit,dailySpent),checkedAt};
  }
  async assertCanSpend(profileId:string,campaignId:string){const state=await this.snapshot(profileId,campaignId);const limits:Array<[string,number|null,number]>=[['mensal',state.monthlyLimit,state.monthlySpent],['da campanha',state.campaignLimit,state.campaignSpent],['de geração',state.generationLimit,state.generationSpent],['diário',state.dailyLimit,state.dailySpent]];for(const[label,limit,spent]of limits)if(limit!==null&&spent>=limit)throw new Error(`Orçamento ${label} atingido (${spent.toFixed(2)} de ${limit.toFixed(2)} ${state.currency}). Registre/revise os custos antes de continuar.`);return state}
}

