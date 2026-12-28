import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { JumperDb } from '../db/database';
import { auditLogs, contents, distributionRecords, mediaAssets, trackingLinks } from '../db/schema';
import type { ContentItem, DistributionRecord, MediaAsset } from '../domain/types';
import type { CredentialService } from './credential-service';
import type { ProfileService } from './profile-service';
import { TikTokPublisherClient, type TikTokPostStatus, type TikTokPrivacy } from '../adapters/tiktok-publisher';
import { InstagramPublisherClient } from '../adapters/instagram-publisher';
import { WhatsAppGroupsClient } from '../adapters/whatsapp-groups';

const inputSchema=z.object({contentId:z.string().uuid(),channel:z.enum(['TikTok','Instagram','WhatsApp','Página própria']),mode:z.enum(['EXPORT','DRAFT','PUBLISH','SCHEDULE']).default('EXPORT'),scheduledAt:z.string().datetime().nullable().default(null),consent:z.boolean().default(false),privacyLevel:z.enum(['PUBLIC_TO_EVERYONE','MUTUAL_FOLLOW_FRIENDS','FOLLOWER_OF_CREATOR','SELF_ONLY']).default('SELF_ONLY'),groupId:z.string().regex(/^\d{5,80}$/).optional(),videoUrl:z.string().url().refine(value=>new URL(value).protocol==='https:').optional()});
const html=(value:string)=>value.replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[char]!));
const isInside=(root:string,candidate:string)=>{const relative=path.relative(path.resolve(root),path.resolve(candidate));return relative!==''&&!relative.startsWith('..')&&!path.isAbsolute(relative)};
export function mapTikTokStatus(value:TikTokPostStatus){if(value.status==='PUBLISH_COMPLETE')return{status:'PUBLISHED' as const,error:null};if(value.status==='FAILED')return{status:'FAILED' as const,error:`TikTok: ${value.fail_reason??'publicação recusada'}`};return{status:'PENDING' as const,error:null}}

export class DistributionService{
  private readonly mediaRoot:string;
  constructor(private readonly db:JumperDb,private readonly exportRoot:string,mediaRoot?:string,private readonly credentials?:CredentialService,private readonly profiles?:ProfileService){this.mediaRoot=mediaRoot??path.join(path.dirname(exportRoot),'media')}

  async list(profileId:string){return await this.db.select().from(distributionRecords).where(eq(distributionRecords.profileId,profileId)).orderBy(desc(distributionRecords.createdAt)) as DistributionRecord[]}

  async distribute(profileId:string,raw:unknown){
    const input=inputSchema.parse(raw);
    const content=(await this.db.select().from(contents).where(and(eq(contents.id,input.contentId),eq(contents.profileId,profileId))).limit(1))[0] as ContentItem|undefined;
    if(!content)throw new Error('Conteúdo não encontrado neste perfil.');
    if(content.status!=='APPROVED')throw new Error('Apenas conteúdo aprovado pode ser distribuído.');
    const candidates=await this.db.select().from(trackingLinks).where(and(eq(trackingLinks.profileId,profileId),eq(trackingLinks.campaignId,content.campaignId),eq(trackingLinks.productId,content.productId),eq(trackingLinks.channel,input.channel),eq(trackingLinks.status,'ACTIVE'))).orderBy(desc(trackingLinks.createdAt));
    const link=candidates.find(item=>item.contentId===content.id)??candidates.find(item=>item.contentId===null);
    if(!link)throw new Error(`${input.channel} exige um link de afiliado ativo para esta campanha e produto.`);
    const assets=await this.db.select().from(mediaAssets).where(and(eq(mediaAssets.profileId,profileId),eq(mediaAssets.contentId,content.id))) as MediaAsset[];
    if(['TikTok','Instagram'].includes(input.channel)&&!assets.some(asset=>asset.kind==='VIDEO'&&asset.status==='READY'&&asset.filePath))throw new Error(`${input.channel} exige um vídeo final pronto.`);
    if(input.mode==='PUBLISH')return this.publish(profileId,input,content,assets,link.destinationUrl);
    if(input.mode!=='EXPORT')throw new Error(`${input.channel}: o modo ${input.mode} ainda não possui execução oficial; use EXPORT ou PUBLISH.`);

    const id=randomUUID(),t=new Date().toISOString(),safeChannel=input.channel.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9-]/g,'-').toLowerCase(),directory=path.join(this.exportRoot,profileId,safeChannel,content.id,`${Date.now()}`),assetDirectory=path.join(directory,'assets');
    await fs.mkdir(assetDirectory,{recursive:true});
    const packagedAssets:{kind:string;status:string;mimeType:string|null;filePath:string}[]=[];
    for(const asset of assets.filter(item=>['READY','PROJECT_READY'].includes(item.status)&&item.filePath)){
      const source=asset.filePath!;
      if(!isInside(path.join(this.mediaRoot,profileId),source))throw new Error('Um artefato de mídia não pertence ao perfil ativo.');
      const extension=path.extname(source).slice(0,12),name=`${asset.kind.toLowerCase()}-${asset.id}${extension}`,destination=path.join(assetDirectory,name);
      await fs.copyFile(source,destination);
      packagedAssets.push({kind:asset.kind,status:asset.status,mimeType:asset.mimeType,filePath:path.posix.join('assets',name)});
    }
    await fs.writeFile(path.join(directory,'caption.txt'),`${content.caption}\n\n${content.disclosure}\n`,'utf8');
    await fs.writeFile(path.join(directory,'script.txt'),content.script,'utf8');
    await fs.writeFile(path.join(directory,'link.txt'),`${link.destinationUrl}\n`,'utf8');
    await fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify({channel:input.channel,content:{id:content.id,hook:content.hook,caption:content.caption,cta:content.cta,disclosure:content.disclosure},affiliate:{linkId:link.id,destinationUrl:link.destinationUrl,provider:link.provider,subIds:link.subIds},assets:packagedAssets,exportedAt:t},null,2),'utf8');
    if(input.channel==='Página própria')await fs.writeFile(path.join(directory,'index.html'),`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(content.hook)}</title><main><h1>${html(content.hook)}</h1><p>${html(content.caption)}</p><a href="${html(link.destinationUrl)}" rel="sponsored noopener">${html(content.cta)}</a><small>${html(content.disclosure)}</small></main>`,'utf8');
    const record={id,profileId,contentId:content.id,channel:input.channel,adapter:'local-export-v2',mode:'EXPORT' as const,status:'EXPORTED' as const,externalId:null,exportPath:directory,scheduledAt:null,publishedAt:null,error:null,createdAt:t,updatedAt:t};
    await this.db.transaction(async tx=>{await tx.insert(distributionRecords).values(record);await tx.insert(auditLogs).values({id:randomUUID(),action:'CONTENT_EXPORTED',entityType:'distribution',entityId:id,actorId:profileId,metadata:{profileId,contentId:content.id,channel:input.channel,exportPath:directory,assetCount:packagedAssets.length,trackingLinkId:link.id},createdAt:t})});
    return record;
  }

  async testConnection(profileId:string,channel:'TikTok'|'Instagram'|'WhatsApp'){
    const checkedAt=new Date().toISOString();
    try{
      let message='Conexão validada.',capabilities:string[]=[];
      if(channel==='TikTok'){const token=await this.credential(profileId,'tiktok','access-token');const creator=await new TikTokPublisherClient(token).queryCreatorInfo();message=`TikTok conectado: ${creator.creator_nickname??creator.creator_username??'criador autorizado'}.`;capabilities=['publish','status']}
      if(channel==='Instagram'){const[token,userId]=await Promise.all([this.credential(profileId,'instagram','access-token'),this.credential(profileId,'instagram','ig-user-id')]);const account=await new InstagramPublisherClient(token,userId).health();message=`Instagram conectado: ${account.username??account.id}.`;capabilities=['publish','status']}
      if(channel==='WhatsApp'){const[token,phoneId,version]=await Promise.all([this.credential(profileId,'whatsapp','access-token'),this.credential(profileId,'whatsapp','phone-number-id'),this.optionalCredential(profileId,'whatsapp','api-version')]);const groups=await new WhatsAppGroupsClient(token,phoneId,fetch,version??'v24.0').listGroups();message=`WhatsApp conectado; ${groups.length} grupo(s) oficial(is) acessível(is).`;capabilities=['groups','publish']}
      await this.profiles?.setIntegrationState(profileId,channel.toLowerCase(),{enabled:true,status:'CONNECTED',capabilities,lastError:null});
      return{service:channel,status:'healthy' as const,message,checkedAt};
    }catch(error){const message=error instanceof Error?error.message:'Falha na conexão';await this.profiles?.setIntegrationState(profileId,channel.toLowerCase(),{enabled:true,status:'ERROR',capabilities:[],lastError:message.slice(0,500)});return{service:channel,status:'unavailable' as const,message,checkedAt}}
  }

  async refreshPublication(profileId:string,id:string){
    const current=(await this.db.select().from(distributionRecords).where(and(eq(distributionRecords.id,id),eq(distributionRecords.profileId,profileId))).limit(1))[0];
    if(!current)throw new Error('Publicação não encontrada neste perfil.');
    if(current.status!=='PENDING'||current.adapter!=='tiktok-content-posting-v2'||!current.externalId)return current as DistributionRecord;
    const token=await this.credential(profileId,'tiktok','access-token'),remote=await new TikTokPublisherClient(token).status(current.externalId),mapped=mapTikTokStatus(remote),updatedAt=new Date().toISOString(),publishedAt=mapped.status==='PUBLISHED'?updatedAt:null;
    await this.db.update(distributionRecords).set({status:mapped.status,error:mapped.error,publishedAt,updatedAt}).where(eq(distributionRecords.id,current.id));
    if(mapped.status!=='PENDING')await this.db.insert(auditLogs).values({id:randomUUID(),action:mapped.status==='PUBLISHED'?'CONTENT_PUBLISHED_CONFIRMED':'CONTENT_PUBLISH_FAILED',entityType:'distribution',entityId:current.id,actorId:profileId,metadata:{profileId,channel:'TikTok',remoteStatus:remote.status,failReason:remote.fail_reason??null,postIds:remote.publicaly_available_post_id??[]},createdAt:updatedAt});
    return{...current,status:mapped.status,error:mapped.error,publishedAt,updatedAt} as DistributionRecord;
  }

  private async publish(profileId:string,input:z.infer<typeof inputSchema>,content:ContentItem,assets:MediaAsset[],destinationUrl:string){
    if(!this.credentials)throw new Error('O cofre de credenciais não está ligado ao publicador.');
    if(input.channel==='Página própria')throw new Error('Página própria deve ser exportada ou hospedada antes da publicação.');
    const video=assets.find(asset=>asset.kind==='VIDEO'&&asset.status==='READY'&&asset.filePath);
    const text=[content.hook,content.caption,content.cta,destinationUrl,content.disclosure].filter(Boolean).join('\n\n');
    const id=randomUUID(),createdAt=new Date().toISOString();
    try{
      let result:{externalId:string;status:'PENDING'|'PUBLISHED'},adapter:string;
      if(input.channel==='TikTok'){
        const token=await this.credential(profileId,'tiktok','access-token');
        if(!video?.filePath||!video.mimeType)throw new Error('Vídeo final ausente para o TikTok.');
        result=await new TikTokPublisherClient(token).publishLocalVideo({filePath:video.filePath,mimeType:video.mimeType,title:[content.caption,content.disclosure].join('\n\n'),privacyLevel:input.privacyLevel as TikTokPrivacy,durationMs:video.durationMs??0,consent:input.consent});adapter='tiktok-content-posting-v2';
      }else if(input.channel==='Instagram'){
        if(!input.videoUrl)throw new Error('Instagram exige a URL HTTPS pública do vídeo compatível com Reels.');
        const[token,userId]=await Promise.all([this.credential(profileId,'instagram','access-token'),this.credential(profileId,'instagram','ig-user-id')]);result=await new InstagramPublisherClient(token,userId).publishHostedReel({videoUrl:input.videoUrl,caption:text,shareToFeed:true});adapter='instagram-content-publishing-v24';
      }else{
        const[token,phoneId,storedGroupId,version]=await Promise.all([this.credential(profileId,'whatsapp','access-token'),this.credential(profileId,'whatsapp','phone-number-id'),this.optionalCredential(profileId,'whatsapp','group-id'),this.optionalCredential(profileId,'whatsapp','api-version')]);const groupId=input.groupId??storedGroupId;if(!groupId)throw new Error('Configure whatsapp / group-id ou informe o grupo oficial.');result=await new WhatsAppGroupsClient(token,phoneId,fetch,version??'v24.0').sendGroupText(groupId,text);adapter='whatsapp-cloud-groups-v24';
      }
      const publishedAt=result.status==='PUBLISHED'?new Date().toISOString():null,record={id,profileId,contentId:content.id,channel:input.channel,adapter,mode:'PUBLISH' as const,status:result.status,externalId:result.externalId,exportPath:null,scheduledAt:input.scheduledAt,publishedAt,error:null,createdAt,updatedAt:new Date().toISOString()};
      await this.db.transaction(async tx=>{await tx.insert(distributionRecords).values(record);await tx.insert(auditLogs).values({id:randomUUID(),action:'CONTENT_PUBLISHED',entityType:'distribution',entityId:id,actorId:profileId,metadata:{profileId,contentId:content.id,channel:input.channel,adapter,externalId:result.externalId,status:result.status},createdAt})});return record;
    }catch(error){const message=(error instanceof Error?error.message:'Falha na publicação').slice(0,1000);await this.db.insert(distributionRecords).values({id,profileId,contentId:content.id,channel:input.channel,adapter:`${input.channel.toLowerCase()}-official`,mode:'PUBLISH',status:'FAILED',externalId:null,exportPath:null,scheduledAt:input.scheduledAt,publishedAt:null,error:message,createdAt,updatedAt:new Date().toISOString()});throw error}
  }

  private async credential(profileId:string,integration:string,keyName:string){const value=await this.optionalCredential(profileId,integration,keyName);if(!value)throw new Error(`Configure ${integration} / ${keyName} no cofre.`);return value}
  private async optionalCredential(profileId:string,integration:string,keyName:string){return this.credentials?.readForAdapter(profileId,integration,keyName)??null}
}
