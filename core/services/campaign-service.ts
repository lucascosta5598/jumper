import { randomUUID } from 'node:crypto';
import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { JumperDb } from '../db/database';
import { auditLogs, campaigns } from '../db/schema';
import type { Campaign, CampaignStatus } from '../domain/types';

export const campaignInputSchema=z.object({name:z.string().trim().min(3).max(120),objective:z.string().trim().min(3).max(500),brief:z.string().trim().max(5000).nullable().default(null),targetAudience:z.string().trim().max(1000).nullable().default(null),channels:z.array(z.enum(['TikTok','Instagram','WhatsApp','Página própria'])).min(1).max(4),approvalMode:z.enum(['MANUAL','ASSISTED','AUTOMATIC']).default('ASSISTED'),contentBudget:z.coerce.number().nonnegative().max(1_000_000).default(0),generationBudget:z.coerce.number().nonnegative().max(1_000_000).default(0),dailyBudget:z.coerce.number().nonnegative().max(1_000_000).nullable().default(null),startAt:z.string().datetime().nullable().default(null),endAt:z.string().datetime().nullable().default(null)}).refine(value=>!value.startAt||!value.endAt||value.endAt>value.startAt,{message:'O fim da campanha deve ser posterior ao início.'});
export type CampaignInput=z.infer<typeof campaignInputSchema>;
const transitions:Record<CampaignStatus,CampaignStatus[]>={DRAFT:['READY','CANCELLED'],READY:['RUNNING','DRAFT','CANCELLED'],RUNNING:['PAUSED','COMPLETED','CANCELLED'],PAUSED:['RUNNING','COMPLETED','CANCELLED'],COMPLETED:[],CANCELLED:[]};

export class CampaignService{
  constructor(private readonly db:JumperDb){}
  async list(profileId:string){return await this.db.select().from(campaigns).where(and(eq(campaigns.profileId,profileId),ne(campaigns.source,'demo'))).orderBy(desc(campaigns.updatedAt)) as Campaign[]}
  async create(profileId:string,raw:unknown){const input=campaignInputSchema.parse(raw),t=new Date().toISOString(),campaign={id:randomUUID(),profileId,status:'DRAFT' as const,...input,source:'manual',createdAt:t,updatedAt:t};await this.db.insert(campaigns).values(campaign);await this.audit(profileId,'CAMPAIGN_CREATED',campaign.id,{channels:input.channels});return campaign as Campaign}
  async update(profileId:string,id:string,raw:unknown){const current=await this.require(profileId,id);if(['COMPLETED','CANCELLED'].includes(current.status))throw new Error('Campanha finalizada não pode ser editada.');const input=campaignInputSchema.partial().parse(raw),updatedAt=new Date().toISOString();await this.db.update(campaigns).set({...input,updatedAt}).where(and(eq(campaigns.id,id),eq(campaigns.profileId,profileId)));await this.audit(profileId,'CAMPAIGN_UPDATED',id,{fields:Object.keys(input)});return{...current,...input,updatedAt}}
  async transition(profileId:string,id:string,status:CampaignStatus){const current=await this.require(profileId,id);if(!transitions[current.status].includes(status))throw new Error(`Transição de ${current.status} para ${status} não permitida.`);const updatedAt=new Date().toISOString();await this.db.update(campaigns).set({status,updatedAt}).where(and(eq(campaigns.id,id),eq(campaigns.profileId,profileId)));await this.audit(profileId,'CAMPAIGN_STATUS_CHANGED',id,{from:current.status,to:status});return{...current,status,updatedAt}}
  private async require(profileId:string,id:string){const value=(await this.db.select().from(campaigns).where(and(eq(campaigns.id,id),eq(campaigns.profileId,profileId),ne(campaigns.source,'demo'))).limit(1))[0];if(!value)throw new Error('Campanha não encontrada neste perfil.');return value as Campaign}
  private async audit(profileId:string,action:string,id:string,metadata:Record<string,unknown>){await this.db.insert(auditLogs).values({id:randomUUID(),action,entityType:'campaign',entityId:id,actorId:profileId,metadata:{...metadata,profileId},createdAt:new Date().toISOString()})}
}
