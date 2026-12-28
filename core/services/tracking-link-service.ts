import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { JumperDb } from '../db/database';
import { auditLogs, campaigns, clicks, products, settings, trackingLinks } from '../db/schema';
import type { TrackingLink, TrackingLinkSummary } from '../domain/types';
import { anonymizeVisitor, createTrackingSlug, validateRedirectTarget } from '../engines/link';

export const trackingLinkInputSchema=z.object({
  campaignId:z.string().uuid(),productId:z.string().uuid(),contentId:z.string().uuid().nullable().default(null),
  channel:z.string().trim().min(2).max(40),provider:z.enum(['shopee','local','own-page']).default('shopee'),label:z.string().trim().max(100).nullable().default(null),
  originUrl:z.string().url().refine(value=>new URL(value).protocol==='https:').nullable().default(null),destinationUrl:z.string().url().refine(value=>new URL(value).protocol==='https:'),
  subIds:z.array(z.string().trim().min(1).max(100)).max(5).default([]),expiresAt:z.string().datetime().nullable().default(null)
});
export type TrackingLinkInput=z.infer<typeof trackingLinkInputSchema>;
const allowedHosts:Record<TrackingLinkInput['provider'],string[]>= {shopee:['shopee.com.br','shope.ee'],local:['shopee.com.br','shope.ee'], 'own-page':[]};

export class TrackingLinkService{
  constructor(private readonly db:JumperDb,private readonly trackingBase='jumper://track/'){}

  async create(profileId:string,raw:unknown):Promise<TrackingLinkSummary>{
    const input=trackingLinkInputSchema.parse(raw);await this.validateOwnership(profileId,input.campaignId,input.productId);
    const hosts=input.provider==='own-page'?[new URL(input.destinationUrl).hostname]:allowedHosts[input.provider];
    const destinationUrl=validateRedirectTarget(input.destinationUrl,hosts),t=new Date().toISOString();
    const link:TrackingLink={id:randomUUID(),profileId,slug:createTrackingSlug(),...input,destinationUrl,status:'ACTIVE',createdAt:t,updatedAt:t};
    await this.db.insert(trackingLinks).values(link);await this.audit(profileId,'TRACKING_LINK_CREATED',link.id,{provider:link.provider,channel:link.channel,productId:link.productId,campaignId:link.campaignId});
    return{...link,clicks:0,humanClicks:0,botClicks:0,uniqueVisitors:0,trackingUrl:this.url(link.slug)};
  }

  async list(profileId:string):Promise<TrackingLinkSummary[]>{
    const links=await this.db.select().from(trackingLinks).where(eq(trackingLinks.profileId,profileId)).orderBy(desc(trackingLinks.createdAt)) as TrackingLink[];
    const events=await this.db.select().from(clicks).orderBy(desc(clicks.occurredAt));
    return links.map(link=>{const own=events.filter(event=>event.linkId===link.id);return{...link,clicks:own.length,humanClicks:own.filter(event=>!event.isBot).length,botClicks:own.filter(event=>event.isBot).length,uniqueVisitors:new Set(own.filter(event=>!event.isBot).map(event=>event.visitorHash)).size,trackingUrl:this.url(link.slug)}});
  }

  async setStatus(profileId:string,id:string,status:TrackingLink['status']){const current=await this.requireOwned(profileId,id),updatedAt=new Date().toISOString();await this.db.update(trackingLinks).set({status,updatedAt}).where(and(eq(trackingLinks.id,id),eq(trackingLinks.profileId,profileId)));await this.audit(profileId,'TRACKING_LINK_STATUS_CHANGED',id,{from:current.status,to:status});return{...current,status,updatedAt}}

  async resolveAndRecord(slug:string,input:{visitorSeed:string;userAgent?:string;referrer?:string}){
    const link=(await this.db.select().from(trackingLinks).where(eq(trackingLinks.slug,slug)).limit(1))[0] as TrackingLink|undefined;
    if(!link||link.status!=='ACTIVE')throw new Error('Link de rastreamento indisponível.');
    if(link.expiresAt&&new Date(link.expiresAt).getTime()<=Date.now()){await this.db.update(trackingLinks).set({status:'EXPIRED',updatedAt:new Date().toISOString()}).where(eq(trackingLinks.id,link.id));throw new Error('Link de rastreamento expirado.');}
    const hosts=link.provider==='own-page'?[new URL(link.destinationUrl).hostname]:allowedHosts[link.provider];const destinationUrl=validateRedirectTarget(link.destinationUrl,hosts);
    const salt=await this.salt(link.profileId),visitorHash=anonymizeVisitor(input.visitorSeed,salt),previous=(await this.db.select().from(clicks).where(and(eq(clicks.linkId,link.id),eq(clicks.visitorHash,visitorHash))).orderBy(desc(clicks.occurredAt)).limit(1))[0];
    const duplicate=previous?Date.now()-new Date(previous.occurredAt).getTime()<5000:false;
    if(!duplicate){const occurredAt=new Date().toISOString(),isBot=this.isBot(input.userAgent??''),referrerHost=this.referrerHost(input.referrer);await this.db.insert(clicks).values({id:randomUUID(),linkId:link.id,visitorHash,isBot,referrerHost,occurredAt});await this.audit(link.profileId,'TRACKING_CLICK_RECORDED',link.id,{isBot,referrerHost})}
    return{destinationUrl,duplicate};
  }

  private url(slug:string){return`${this.trackingBase.replace(/\/?$/,'/')}${slug}`}
  private isBot(userAgent:string){return/(bot|crawler|spider|preview|facebookexternalhit|whatsapp|telegram)/i.test(userAgent)}
  private referrerHost(value?:string){if(!value)return null;try{return new URL(value).hostname.slice(0,253)}catch{return null}}
  private async validateOwnership(profileId:string,campaignId:string,productId:string){const[campaign,product]=await Promise.all([this.db.select({id:campaigns.id}).from(campaigns).where(and(eq(campaigns.id,campaignId),eq(campaigns.profileId,profileId))).limit(1),this.db.select({id:products.id}).from(products).where(and(eq(products.id,productId),eq(products.profileId,profileId))).limit(1)]);if(!campaign[0]||!product[0])throw new Error('Campanha ou produto não pertence ao perfil ativo.')}
  private async requireOwned(profileId:string,id:string){const link=(await this.db.select().from(trackingLinks).where(and(eq(trackingLinks.id,id),eq(trackingLinks.profileId,profileId))).limit(1))[0];if(!link)throw new Error('Link não encontrado neste perfil.');return link as TrackingLink}
  private async salt(profileId:string){const key=`tracking-salt:${profileId}`,existing=(await this.db.select().from(settings).where(eq(settings.key,key)).limit(1))[0];if(existing)return existing.value;const value=randomBytes(32).toString('hex'),updatedAt=new Date().toISOString();await this.db.insert(settings).values({key,value,updatedAt});return value}
  private async audit(profileId:string,action:string,entityId:string,metadata:Record<string,unknown>){await this.db.insert(auditLogs).values({id:randomUUID(),action,entityType:'tracking_link',entityId,actorId:profileId,metadata:{...metadata,profileId},createdAt:new Date().toISOString()})}
}
