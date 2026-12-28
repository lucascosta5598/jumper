/// <reference types="vite/client" />
import type { AuditLogRecord,BudgetSnapshot,Campaign,CampaignStatus,ContentItem,DashboardSnapshot,DistributionRecord,FinancialAnalytics,FinancialEvent,MediaAsset,MinerRule,MinerRun,Offer,Product,ProductStatus,QueueJob,ReviewStatus,TrackingLink,TrackingLinkSummary } from '../core/domain/types';
import type { CreateProfileInput,IntegrationState,Profile } from '../core/domain/profile';
import type { ProductInput } from '../core/services/product-service';
import type { MinerRuleInput } from '../core/services/miner-service';
import type { TrackingLinkInput } from '../core/services/tracking-link-service';
import type { CampaignInput } from '../core/services/campaign-service';

export interface AppStatus{status:'starting'|'ready'|'error';message:string;previousCrash:boolean;restored:boolean}
export interface SetupState{profileId:string;step:number;completed:boolean;settings:Record<string,unknown>;readiness:{score:number;ready:string[];attention:string[]}}
export interface DetailedHealth{service:string;status:'healthy'|'degraded'|'disabled'|'unavailable';message:string;checkedAt:string}

declare global{
  interface Window{jumper:{
    status():Promise<AppStatus>;onStatusChanged(listener:(status:AppStatus)=>void):()=>void;dashboard():Promise<DashboardSnapshot>;
    profiles:{list():Promise<Profile[]>;active():Promise<Profile|null>;create(input:CreateProfileInput):Promise<Profile>;update(id:string,input:Partial<CreateProfileInput>):Promise<Profile>;activate(id:string):Promise<Profile>;settings(id:string):Promise<Record<string,unknown>>;setSetting(profileId:string,key:string,value:unknown):Promise<void>;integrations(id:string):Promise<IntegrationState[]>};
    credentials:{save(input:{profileId:string;integration:string;keyName:string;value:string;scopes?:string[];expiresAt?:string|null}):Promise<{stored:boolean;storageRef:string}>;exists(profileId:string,integration:string,keyName:string):Promise<boolean>;delete(profileId:string,integration:string,keyName:string):Promise<{deleted:boolean}>};
    setup:{state(profileId:string):Promise<SetupState>;save(profileId:string,step:number,values:Record<string,unknown>):Promise<SetupState>;complete(profileId:string):Promise<SetupState>;reopen(profileId:string):Promise<SetupState>};
    healthAll(profileId:string):Promise<DetailedHealth[]>;selectDirectory():Promise<string|null>;
    audit:{list(profileId:string,limit?:number):Promise<AuditLogRecord[]>};
    artifacts:{reveal(profileId:string,filePath:string):Promise<{opened:true}>};
    products:{list(query?:string):Promise<Product[]>;save(input:ProductInput):Promise<{action:'created'|'updated';product:Product}>;setStatus(id:string,status:ProductStatus):Promise<Product>;importCsv():Promise<{total:number;created:number;updated:number;failed:{row:number;message:string}[]}|null>};
    offers:{history(productId:string):Promise<Offer[]>;capture(productId:string,offer:Omit<Offer,'id'|'productId'|'status'|'discount'|'capturedAt'>):Promise<unknown>};
    marketplace:{testShopee(profileId:string):Promise<{service:string;status:string;message:string;checkedAt:string}>;mineShopee(profileId:string,query:string):Promise<{found:number;created:number;updated:number}>;createShopeeLink(profileId:string,originUrl:string,subIds:string[]):Promise<{url:string;longUrl:string;expiresAt:null}>;syncShopeeConversions(profileId:string,from:string,to:string):Promise<string>};
    miner:{listRules(profileId:string):Promise<MinerRule[]>;createRule(profileId:string,input:MinerRuleInput):Promise<MinerRule>;updateRule(profileId:string,id:string,input:Partial<MinerRuleInput>):Promise<MinerRule>;listRuns(profileId:string,limit?:number):Promise<MinerRun[]>;runItems(profileId:string,runId:string):Promise<Array<{id:string;runId:string;productId:string|null;decision:string;reasons:string[];score:number|null;createdAt:string}>>;run(profileId:string,ruleId:string):Promise<MinerRun>;enqueue(profileId:string,ruleId:string,runAt?:string):Promise<string>};
    queue:{list(profileId:string,limit?:number):Promise<QueueJob[]>;cancel(profileId:string,id:string):Promise<{id:string;status:'CANCELLED'}>;retry(profileId:string,id:string):Promise<{id:string;status:'PENDING'}>};
    links:{list(profileId:string):Promise<TrackingLinkSummary[]>;createOfficial(input:{profileId:string;campaignId:string;productId:string;contentId?:string|null;channel:string;label?:string|null;originUrl:string;subIds?:string[]}):Promise<TrackingLinkSummary>;createLocal(profileId:string,input:TrackingLinkInput):Promise<TrackingLinkSummary>;setStatus(profileId:string,id:string,status:TrackingLink['status']):Promise<TrackingLink>;testClick(slug:string,visitorSeed:string):Promise<{destinationUrl:string;duplicate:boolean}>};
    campaigns:{list(profileId:string):Promise<Campaign[]>;create(profileId:string,input:CampaignInput):Promise<Campaign>;update(profileId:string,id:string,input:Partial<CampaignInput>):Promise<Campaign>;transition(profileId:string,id:string,status:CampaignStatus):Promise<Campaign>};
    contents:{list(profileId:string,status?:ReviewStatus):Promise<ContentItem[]>;generate(profileId:string,input:{productId:string;campaignId:string;template?:'Problema e solução'|'Oferta'|'Lista rápida'|'Antes e depois';variants?:number}):Promise<ContentItem[]>;update(profileId:string,id:string,input:Pick<ContentItem,'hook'|'script'|'caption'|'cta'|'disclosure'>):Promise<ContentItem>;review(profileId:string,id:string,decision:'APPROVED'|'REJECTED',note?:string):Promise<ContentItem>};
    media:{list(profileId:string,contentId?:string):Promise<MediaAsset[]>;voice(profileId:string,contentId:string,config?:{voice?:string;instructions?:string}):Promise<MediaAsset>;videoProject(profileId:string,contentId:string):Promise<MediaAsset>};
    distribution:{list(profileId:string):Promise<DistributionRecord[]>;export(profileId:string,input:{contentId:string;channel:'TikTok'|'Instagram'|'WhatsApp'|'Página própria';mode?:'EXPORT'|'PUBLISH';consent?:boolean;privacyLevel?:'PUBLIC_TO_EVERYONE'|'MUTUAL_FOLLOW_FRIENDS'|'FOLLOWER_OF_CREATOR'|'SELF_ONLY';groupId?:string;videoUrl?:string}):Promise<DistributionRecord>;test(profileId:string,channel:'TikTok'|'Instagram'|'WhatsApp'):Promise<DetailedHealth>};
    financial:{list(profileId:string,limit?:number):Promise<FinancialEvent[]>;create(profileId:string,input:unknown):Promise<{action:'created'|'updated';event:FinancialEvent}>;analytics(profileId:string,from?:string,to?:string):Promise<FinancialAnalytics>;importCsv(profileId:string):Promise<{total:number;created:number;updated:number;failed:{row:number;message:string}[]}|null>};
    budget:{snapshot(profileId:string,campaignId?:string|null):Promise<BudgetSnapshot>};
    pipeline:{enqueue(profileId:string,type:'CONTENT_GENERATE'|'VOICE_GENERATE'|'VIDEO_PROJECT'|'DISTRIBUTE',input:unknown,runAt?:string):Promise<string>};
    createContent(productId:string,campaignId:string):Promise<unknown>;review(id:string,decision:'APPROVED'|'REJECTED',note?:string):Promise<void>;backup():Promise<string|null>;restore():Promise<unknown>;health():Promise<unknown>;
  }}
}
export {};
