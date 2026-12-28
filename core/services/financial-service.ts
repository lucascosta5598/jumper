import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, lte, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { JumperDb } from '../db/database';
import { auditLogs, campaigns, financialEvents, products, trackingLinks } from '../db/schema';
import type { FinancialAnalytics, FinancialEvent, FinancialKind } from '../domain/types';
import { parseDelimited } from '../engines/csv';

const nullableId=z.preprocess(value=>value===''||value===undefined?null:value,z.string().uuid().nullable());
const nullableText=z.preprocess(value=>value===''||value===undefined?null:value,z.string().trim().max(200).nullable());
const money=z.preprocess(value=>typeof value==='string'?Number(value.trim().replace(/\.(?=\d{3}(?:\D|$))/g,'').replace(',','.')):value,z.number().finite().nonnegative());
const nullableMoney=z.preprocess(value=>value===''||value===undefined||value===null?null:value,money.nullable());
const occurredAt=z.preprocess(value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value}T12:00:00.000Z`:value,z.string().datetime());
export const financialEventInputSchema=z.object({
  kind:z.enum(['SALE','COMMISSION','COST_AI','COST_VOICE','COST_VIDEO','COST_INFRASTRUCTURE','COST_OPERATIONAL']),
  amount:money,
  currency:z.string().trim().length(3).transform(value=>value.toUpperCase()).default('BRL'),
  campaignId:nullableId.default(null),productId:nullableId.default(null),trackingLinkId:nullableId.default(null),
  provider:z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/).default('manual'),
  externalId:nullableText.default(null),orderId:nullableText.default(null),
  status:z.enum(['PENDING','CONFIRMED','CANCELLED','REFUNDED']).default('CONFIRMED'),
  grossAmount:nullableMoney.default(null),commissionAmount:nullableMoney.default(null),
  occurredAt:occurredAt.default(()=>new Date().toISOString()),metadata:z.record(z.string(),z.unknown()).default({})
});
export type FinancialEventInput=z.infer<typeof financialEventInputSchema>;

export class FinancialService{
  constructor(private readonly db:JumperDb){}
  async list(profileId:string,limit=250){return await this.db.select().from(financialEvents).where(and(eq(financialEvents.profileId,profileId),ne(financialEvents.provider,'demo'))).orderBy(desc(financialEvents.occurredAt)).limit(limit) as FinancialEvent[]}
  async create(profileId:string,raw:unknown){
    const input=financialEventInputSchema.parse(raw);
    await this.assertOwnership(profileId,input);
    const t=new Date().toISOString();
    if(input.externalId){
      const existing=(await this.db.select().from(financialEvents).where(and(eq(financialEvents.profileId,profileId),eq(financialEvents.provider,input.provider),eq(financialEvents.externalId,input.externalId))).limit(1))[0];
      if(existing){
        await this.db.update(financialEvents).set({...input,updatedAt:t,importedAt:existing.importedAt??t}).where(and(eq(financialEvents.id,existing.id),eq(financialEvents.profileId,profileId)));
        await this.audit(profileId,'FINANCIAL_EVENT_UPDATED',existing.id,{provider:input.provider,externalId:input.externalId});
        return{action:'updated' as const,event:{...existing,...input,updatedAt:t} as FinancialEvent};
      }
    }
    const id=randomUUID(),event={id,profileId,...input,importedAt:t,updatedAt:t};
    await this.db.insert(financialEvents).values(event);
    await this.audit(profileId,'FINANCIAL_EVENT_CREATED',id,{provider:input.provider,externalId:input.externalId,kind:input.kind,status:input.status});
    return{action:'created' as const,event:event as FinancialEvent};
  }
  async importCsv(profileId:string,text:string,provider='csv'){const rows=parseDelimited(text),result={total:rows.length,created:0,updated:0,failed:[] as{row:number;message:string}[]};for(let index=0;index<rows.length;index++){try{const row=rows[index];const saved=await this.create(profileId,{...row,provider:row.provider||provider,metadata:{import:'csv'}});result[saved.action]++}catch(error){result.failed.push({row:index+2,message:error instanceof Error?error.message:'Linha inválida'})}}return result}
  async analytics(profileId:string,from?:string,to?:string):Promise<FinancialAnalytics>{const clauses=[eq(financialEvents.profileId,profileId),ne(financialEvents.provider,'demo')];if(from)clauses.push(gte(financialEvents.occurredAt,from));if(to)clauses.push(lte(financialEvents.occurredAt,to));const rows=await this.db.select().from(financialEvents).where(and(...clauses)) as FinancialEvent[];const valid=rows.filter(item=>item.status==='CONFIRMED');const commissions=valid.filter(item=>item.kind==='COMMISSION').reduce((sum,item)=>sum+(item.commissionAmount??item.amount),0);const pending=rows.filter(item=>item.kind==='COMMISSION'&&item.status==='PENDING').reduce((sum,item)=>sum+(item.commissionAmount??item.amount),0);const costs=valid.filter(item=>item.kind.startsWith('COST_')).reduce((sum,item)=>sum+item.amount,0);const grossSales=valid.filter(item=>item.kind==='SALE').reduce((sum,item)=>sum+(item.grossAmount??item.amount),0);const orderKeys=new Set(valid.filter(item=>item.kind==='SALE'||item.kind==='COMMISSION').map(item=>item.orderId??item.externalId??item.id));const points=this.lastEightMonths();const buckets=new Map(points.map(point=>[point.key,{label:point.label,commissions:0,costs:0,profit:0}]));for(const item of valid){const key=item.occurredAt.slice(0,7),bucket=buckets.get(key);if(!bucket)continue;if(item.kind==='COMMISSION')bucket.commissions+=item.commissionAmount??item.amount;if(item.kind.startsWith('COST_'))bucket.costs+=item.amount;bucket.profit=bucket.commissions-bucket.costs}const costMap=new Map<FinancialKind,number>();for(const item of valid.filter(item=>item.kind.startsWith('COST_')))costMap.set(item.kind,(costMap.get(item.kind)??0)+item.amount);return{grossSales,confirmedCommissions:commissions,pendingCommissions:pending,costs,profit:commissions-costs,orders:orderKeys.size,trend:[...buckets.values()],costBreakdown:[...costMap].map(([kind,amount])=>({kind,amount})).sort((a,b)=>b.amount-a.amount)}}
  private lastEightMonths(){const formatter=new Intl.DateTimeFormat('pt-BR',{month:'short'}),result:{key:string;label:string}[]=[];const base=new Date();base.setUTCDate(1);for(let offset=7;offset>=0;offset--){const date=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()-offset,1));result.push({key:date.toISOString().slice(0,7),label:formatter.format(date).replace('.','')})}return result}
  private async assertOwnership(profileId:string,input:FinancialEventInput){if(input.campaignId&&!await this.exists(campaigns,input.campaignId,profileId))throw new Error('Campanha não pertence ao perfil.');if(input.productId&&!await this.exists(products,input.productId,profileId))throw new Error('Produto não pertence ao perfil.');if(input.trackingLinkId&&!await this.exists(trackingLinks,input.trackingLinkId,profileId))throw new Error('Link não pertence ao perfil.')}
  private async exists(table:typeof campaigns|typeof products|typeof trackingLinks,id:string,profileId:string){return Boolean((await this.db.select({id:table.id}).from(table as never).where(and(eq(table.id,id),eq(table.profileId,profileId))).limit(1))[0])}
  private async audit(profileId:string,action:string,id:string,metadata:Record<string,unknown>){await this.db.insert(auditLogs).values({id:randomUUID(),action,entityType:'financial_event',entityId:id,actorId:profileId,metadata:{...metadata,profileId},createdAt:new Date().toISOString()})}
}
