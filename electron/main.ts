import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Client } from '@libsql/client';
import { openDatabase } from '../core/db/database';
import { JumperService } from '../core/services/jumper-service';
import { ProfileService } from '../core/services/profile-service';
import { CredentialService } from '../core/services/credential-service';
import { SetupService } from '../core/services/setup-service';
import { HealthService } from '../core/services/health-service';
import { ProductService } from '../core/services/product-service';
import { OfferService } from '../core/services/offer-service';
import { MarketplaceService } from '../core/services/marketplace-service';
import { MinerService, minerRuleInputSchema } from '../core/services/miner-service';
import { TrackingLinkService, trackingLinkInputSchema } from '../core/services/tracking-link-service';
import { PersistentQueue, QueueWorker } from '../core/queue/persistent-queue';
import { SqliteQueueStore } from '../core/queue/sqlite-queue-store';
import { CampaignService, campaignInputSchema } from '../core/services/campaign-service';
import { ContentService } from '../core/services/content-service';
import { MediaService } from '../core/services/media-service';
import { DistributionService } from '../core/services/distribution-service';
import { FinancialService } from '../core/services/financial-service';
import { ConversionSyncService } from '../core/services/conversion-sync-service';
import { AuditService } from '../core/services/audit-service';
import { MinerScheduler } from '../core/services/miner-scheduler';
import { planAutomaticPipeline } from '../core/services/automatic-pipeline';
import { BudgetService } from '../core/services/budget-service';
import { FileCredentialVault } from '../core/security/file-credential-vault';
import { BackupManager } from '../core/runtime/backup';
import { FileLogger } from '../core/runtime/logger';
import { LifecycleMarker } from '../core/runtime/lifecycle';
import { WindowStateStore } from '../core/runtime/window-state';
import { isArtifactPathAllowed } from '../core/runtime/artifact-path';
import { ElectronCanvasVideoRenderer } from './video-renderer';

let service:JumperService|undefined;
let profileService:ProfileService|undefined;
let credentialService:CredentialService|undefined;
let setupService:SetupService|undefined;
let healthService:HealthService|undefined;
let productService:ProductService|undefined;
let offerService:OfferService|undefined;
let marketplaceService:MarketplaceService|undefined;
let minerService:MinerService|undefined;
let trackingLinkService:TrackingLinkService|undefined;
let queue:PersistentQueue|undefined;
let queueStore:SqliteQueueStore|undefined;
let queueWorker:QueueWorker|undefined;
let campaignService:CampaignService|undefined;
let contentService:ContentService|undefined;
let mediaService:MediaService|undefined;
let distributionService:DistributionService|undefined;
let financialService:FinancialService|undefined;
let conversionSyncService:ConversionSyncService|undefined;
let auditService:AuditService|undefined;
let budgetService:BudgetService|undefined;
let minerScheduleTimer:ReturnType<typeof setInterval>|undefined;
let client:Client|undefined;
let mainWindow:BrowserWindow|undefined;
let backupManager:BackupManager|undefined;
let logger:FileLogger;
let lifecycle:LifecycleMarker;
let startupState:{status:'starting'|'ready'|'error';message:string;previousCrash:boolean;restored:boolean}={status:'starting',message:'Inicializando o Jumper',previousCrash:false,restored:false};

const contentSchema=z.object({productId:z.string().uuid(),campaignId:z.string().uuid()});
const reviewSchema=z.object({id:z.string().uuid(),decision:z.enum(['APPROVED','REJECTED']),note:z.string().max(1000).optional()});
const profileSchema=z.object({name:z.string().trim().min(2).max(80),country:z.string().length(2),language:z.string().min(2).max(16),currency:z.string().length(3),timezone:z.string().min(3).max(80),mode:z.enum(['MANUAL','ASSISTED','AUTOMATIC'])});
const credentialSchema=z.object({profileId:z.string().uuid(),integration:z.string().regex(/^[a-z0-9-]{2,40}$/),keyName:z.string().regex(/^[a-zA-Z0-9._-]{2,80}$/),value:z.string().min(1).max(10000),scopes:z.array(z.string().max(120)).max(50).optional(),expiresAt:z.string().datetime().nullable().optional()});
const credentialIdentity=credentialSchema.pick({profileId:true,integration:true,keyName:true});
const setupSaveSchema=z.object({profileId:z.string().uuid(),step:z.number().int().min(0).max(5),values:z.record(z.string(),z.unknown())});

function requireService(){if(!service)throw new Error('O núcleo do Jumper ainda não está disponível.');return service}
function requireProfiles(){if(!profileService)throw new Error('Os perfis ainda não estão disponíveis.');return profileService}
function requireCredentials(){if(!credentialService)throw new Error('O cofre ainda não está disponível.');return credentialService}
function requireSetup(){if(!setupService)throw new Error('O assistente ainda não está disponível.');return setupService}
function requireHealth(){if(!healthService)throw new Error('O diagnóstico ainda não está disponível.');return healthService}
function requireProducts(){if(!productService)throw new Error('O Product Engine ainda não está disponível.');return productService}
function requireOffers(){if(!offerService)throw new Error('O Offer Engine ainda não está disponível.');return offerService}
function requireMarketplace(){if(!marketplaceService)throw new Error('O Marketplace Engine ainda não está disponível.');return marketplaceService}
function requireMiner(){if(!minerService)throw new Error('O Miner Engine ainda não está disponível.');return minerService}
function requireTrackingLinks(){if(!trackingLinkService)throw new Error('O Link Engine ainda não está disponível.');return trackingLinkService}
function requireQueue(){if(!queue||!queueStore)throw new Error('A fila persistente ainda não está disponível.');return{queue,store:queueStore}}
function requireCampaigns(){if(!campaignService)throw new Error('O Campaign Engine ainda não está disponível.');return campaignService}
function requireContents(){if(!contentService)throw new Error('O Content Engine ainda não está disponível.');return contentService}
function requireMedia(){if(!mediaService)throw new Error('O Media Engine ainda não está disponível.');return mediaService}
function requireDistribution(){if(!distributionService)throw new Error('O Distribution Engine ainda não está disponível.');return distributionService}
function requireFinancial(){if(!financialService)throw new Error('O módulo financeiro ainda não está disponível.');return financialService}
function requireConversionSync(){if(!conversionSyncService)throw new Error('O robô de conversões ainda não está disponível.');return conversionSyncService}
function requireAudit(){if(!auditService)throw new Error('A auditoria ainda não está disponível.');return auditService}
function requireBudget(){if(!budgetService)throw new Error('O controle de orçamento ainda não está disponível.');return budgetService}
async function activeProfileId(){const profile=await requireProfiles().active();if(!profile)throw new Error('Nenhum perfil ativo.');return profile.id}
function assertTrusted(event:IpcMainInvokeEvent){const url=event.senderFrame?.url;if(!url)throw new Error('Frame IPC ausente');if(process.env.VITE_DEV_SERVER_URL){if(url.startsWith(process.env.VITE_DEV_SERVER_URL))return}else if(url.startsWith('file://'))return;throw new Error('Origem IPC não autorizada')}
function handle(channel:string,handler:(event:IpcMainInvokeEvent,payload:unknown)=>Promise<unknown>|unknown){ipcMain.handle(channel,async(event,payload)=>{try{assertTrusted(event);return await handler(event,payload)}catch(error){logger.error(`IPC falhou: ${channel}`,error);throw error instanceof Error?error:new Error('Falha interna')}})}

function registerIpc(){
  handle('app:status',()=>startupState);
  handle('dashboard',()=>requireService().dashboard());
  handle('health',async()=>({database:service?'healthy':'unavailable',credentialProtection:safeStorage.isEncryptionAvailable()?'available':'unavailable',previousCrash:startupState.previousCrash,restored:startupState.restored,at:new Date().toISOString()}));
  handle('health:all',(_e,payload)=>requireHealth().checkAll(z.string().uuid().parse(payload)));
  handle('audit:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),limit:z.number().int().min(1).max(500).default(100)}).parse(payload);return requireAudit().list(value.profileId,value.limit)});
  handle('artifacts:reveal',async(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),filePath:z.string().min(1).max(3000)}).parse(payload);if(value.profileId!==await activeProfileId()||!isArtifactPathAllowed(app.getPath('userData'),value.profileId,value.filePath))throw new Error('O arquivo não pertence ao perfil ativo.');const resolved=path.resolve(value.filePath),stat=await fs.stat(resolved);if(stat.isDirectory()){const message=await shell.openPath(resolved);if(message)throw new Error(message)}else shell.showItemInFolder(resolved);return{opened:true}});
  handle('profiles:list',()=>requireProfiles().list());
  handle('profiles:active',()=>requireProfiles().active());
  handle('profiles:create',(_e,payload)=>requireProfiles().create(profileSchema.parse(payload)));
  handle('profiles:update',(_e,payload)=>{const value=z.object({id:z.string().uuid(),input:profileSchema.partial()}).parse(payload);return requireProfiles().update(value.id,value.input)});
  handle('profiles:activate',(_e,payload)=>requireProfiles().activate(z.string().uuid().parse(payload)));
  handle('profiles:settings',(_e,payload)=>requireProfiles().settings(z.string().uuid().parse(payload)));
  handle('profiles:setting:set',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),key:z.string().regex(/^[a-zA-Z0-9._-]{2,100}$/),value:z.unknown()}).parse(payload);return requireProfiles().setSetting(value.profileId,value.key,value.value)});
  handle('profiles:integrations',(_e,payload)=>requireProfiles().integrations(z.string().uuid().parse(payload)));
  handle('credentials:save',(_e,payload)=>requireCredentials().save(credentialSchema.parse(payload)));
  handle('credentials:exists',(_e,payload)=>{const value=credentialIdentity.parse(payload);return requireCredentials().exists(value.profileId,value.integration,value.keyName)});
  handle('credentials:delete',(_e,payload)=>{const value=credentialIdentity.parse(payload);return requireCredentials().delete(value.profileId,value.integration,value.keyName)});
  handle('setup:state',(_e,payload)=>requireSetup().state(z.string().uuid().parse(payload)));
  handle('setup:save',(_e,payload)=>{const value=setupSaveSchema.parse(payload);return requireSetup().save(value.profileId,{step:value.step,values:value.values})});
  handle('setup:complete',(_e,payload)=>requireSetup().complete(z.string().uuid().parse(payload)));
  handle('setup:reopen',(_e,payload)=>requireSetup().reopen(z.string().uuid().parse(payload)));
  handle('dialog:directory',async()=>{const result=await dialog.showOpenDialog(mainWindow!,{title:'Selecionar pasta de mídia do Jumper',properties:['openDirectory','createDirectory']});return result.canceled?null:result.filePaths[0]});
  handle('products:list',(_e,payload)=>requireProducts().list(z.string().max(200).optional().parse(payload)));
  handle('products:save',(_e,payload)=>requireProducts().upsert(payload));
  handle('products:status',(_e,payload)=>{const value=z.object({id:z.string().uuid(),status:z.enum(['PENDING','APPROVED','REJECTED','ARCHIVED'])}).parse(payload);return requireProducts().setStatus(value.id,value.status)});
  handle('products:import-csv',async()=>{const result=await dialog.showOpenDialog(mainWindow!,{title:'Importar produtos autorizados',properties:['openFile'],filters:[{name:'Planilha CSV',extensions:['csv','txt']}]});if(result.canceled)return null;const text=await fs.readFile(result.filePaths[0],'utf8');return requireProducts().importCsv(text,'csv')});
  handle('offers:history',(_e,payload)=>requireOffers().history(z.string().uuid().parse(payload)));
  handle('offers:capture',(_e,payload)=>{const value=z.object({productId:z.string().uuid(),offer:z.unknown()}).parse(payload);return requireOffers().capture(value.productId,value.offer)});
  handle('marketplace:shopee:test',(_e,payload)=>requireMarketplace().testShopee(z.string().uuid().parse(payload)));
  handle('marketplace:shopee:mine',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),query:z.string().trim().min(2).max(120)}).parse(payload);return requireMarketplace().mineShopee(value.profileId,value.query)});
  handle('marketplace:shopee:link',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),originUrl:z.string().url().refine(url=>new URL(url).protocol==='https:'),subIds:z.array(z.string().max(100)).max(5).default([])}).parse(payload);return requireMarketplace().createAffiliateLink(value.profileId,value.originUrl,value.subIds)});
  handle('marketplace:shopee:sync',async(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),from:z.string().datetime(),to:z.string().datetime()}).parse(payload),existing=(await requireQueue().store.list(value.profileId,200)).find(job=>job.type==='SHOPEE_SYNC_CONVERSIONS'&&['PENDING','RUNNING'].includes(job.status));if(existing)return existing.id;return requireQueue().queue.add(value.profileId,'SHOPEE_SYNC_CONVERSIONS',{profileId:value.profileId,from:value.from,to:value.to,recurring:true})});
  handle('miner:rules:list',(_e,payload)=>requireMiner().listRules(z.string().uuid().parse(payload)));
  handle('miner:rules:create',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:minerRuleInputSchema}).parse(payload);return requireMiner().createRule(value.profileId,value.input)});
  handle('miner:rules:update',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),input:minerRuleInputSchema.partial()}).parse(payload);return requireMiner().updateRule(value.profileId,value.id,value.input)});
  handle('miner:runs:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),limit:z.number().int().min(1).max(100).default(30)}).parse(payload);return requireMiner().listRuns(value.profileId,value.limit)});
  handle('miner:runs:items',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),runId:z.string().uuid()}).parse(payload);return requireMiner().runItems(value.profileId,value.runId)});
  handle('miner:run',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),ruleId:z.string().uuid()}).parse(payload);return requireMiner().run(value.profileId,value.ruleId)});
  handle('miner:enqueue',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),ruleId:z.string().uuid(),runAt:z.string().datetime().optional()}).parse(payload);return requireQueue().queue.add(value.profileId,'MINER_RUN',{profileId:value.profileId,ruleId:value.ruleId},value.runAt?new Date(value.runAt):new Date())});
  handle('links:list',(_e,payload)=>requireTrackingLinks().list(z.string().uuid().parse(payload)));
  handle('links:create-official',async(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),campaignId:z.string().uuid(),productId:z.string().uuid(),contentId:z.string().uuid().nullable().default(null),channel:z.string().trim().min(2).max(40),label:z.string().trim().max(100).nullable().default(null),originUrl:z.string().url().refine(url=>new URL(url).protocol==='https:'),subIds:z.array(z.string().trim().min(1).max(100)).max(5).default([])}).parse(payload);const generated=await requireMarketplace().createAffiliateLink(value.profileId,value.originUrl,value.subIds);return requireTrackingLinks().create(value.profileId,{...value,provider:'shopee',destinationUrl:generated.url,expiresAt:generated.expiresAt})});
  handle('links:create-local',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:trackingLinkInputSchema}).parse(payload);return requireTrackingLinks().create(value.profileId,value.input)});
  handle('links:status',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),status:z.enum(['ACTIVE','PAUSED','EXPIRED','BROKEN'])}).parse(payload);return requireTrackingLinks().setStatus(value.profileId,value.id,value.status)});
  handle('links:test-click',(_e,payload)=>{const value=z.object({slug:z.string().regex(/^[\w-]{12}$/),visitorSeed:z.string().min(8).max(500)}).parse(payload);return requireTrackingLinks().resolveAndRecord(value.slug,{visitorSeed:value.visitorSeed,userAgent:'jumper-local-test'})});
  handle('queue:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),limit:z.number().int().min(1).max(200).default(100)}).parse(payload);return requireQueue().store.list(value.profileId,value.limit)});
  handle('queue:cancel',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid()}).parse(payload);return requireQueue().store.cancel(value.profileId,value.id)});
  handle('queue:retry',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid()}).parse(payload);return requireQueue().store.retry(value.profileId,value.id)});
  handle('campaigns:list',(_e,payload)=>requireCampaigns().list(z.string().uuid().parse(payload)));
  handle('campaigns:create',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:campaignInputSchema}).parse(payload);return requireCampaigns().create(value.profileId,value.input)});
  handle('campaigns:update',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),input:campaignInputSchema.partial()}).parse(payload);return requireCampaigns().update(value.profileId,value.id,value.input)});
  handle('campaigns:transition',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),status:z.enum(['DRAFT','READY','RUNNING','PAUSED','COMPLETED','CANCELLED'])}).parse(payload);return requireCampaigns().transition(value.profileId,value.id,value.status)});
  handle('contents:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),status:z.enum(['REQUESTED','GENERATING','REVIEW','APPROVED','REJECTED','FAILED']).optional()}).parse(payload);return requireContents().list(value.profileId,value.status)});
  handle('contents:generate',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:z.object({productId:z.string().uuid(),campaignId:z.string().uuid(),template:z.enum(['Problema e solução','Oferta','Lista rápida','Antes e depois']).default('Problema e solução'),variants:z.number().int().min(1).max(5).default(1)})}).parse(payload);return requireContents().generate(value.profileId,value.input)});
  handle('contents:update',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),input:z.unknown()}).parse(payload);return requireContents().updateCopy(value.profileId,value.id,value.input)});
  handle('contents:review',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),id:z.string().uuid(),decision:z.enum(['APPROVED','REJECTED']),note:z.string().max(1000).optional()}).parse(payload);return requireContents().review(value.profileId,value.id,value.decision,value.note)});
  handle('media:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),contentId:z.string().uuid().optional()}).parse(payload);return requireMedia().list(value.profileId,value.contentId)});
  handle('media:voice',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),contentId:z.string().uuid(),config:z.unknown().optional()}).parse(payload);return requireMedia().generateVoice(value.profileId,value.contentId,value.config)});
  handle('media:video-project',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),contentId:z.string().uuid()}).parse(payload);return requireMedia().createVideoProject(value.profileId,value.contentId)});
  handle('distribution:list',(_e,payload)=>requireDistribution().list(z.string().uuid().parse(payload)));
  handle('distribution:export',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:z.unknown()}).parse(payload);return requireDistribution().distribute(value.profileId,value.input)});
  handle('distribution:test',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),channel:z.enum(['TikTok','Instagram','WhatsApp'])}).parse(payload);return requireDistribution().testConnection(value.profileId,value.channel)});
  handle('financial:list',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),limit:z.number().int().min(1).max(1000).default(250)}).parse(payload);return requireFinancial().list(value.profileId,value.limit)});
  handle('financial:create',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),input:z.unknown()}).parse(payload);return requireFinancial().create(value.profileId,value.input)});
  handle('financial:analytics',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),from:z.string().datetime().optional(),to:z.string().datetime().optional()}).parse(payload);return requireFinancial().analytics(value.profileId,value.from,value.to)});
  handle('budget:snapshot',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),campaignId:z.string().uuid().nullable().optional()}).parse(payload);return requireBudget().snapshot(value.profileId,value.campaignId)});
  handle('financial:import-csv',async(_e,payload)=>{const value=z.object({profileId:z.string().uuid()}).parse(payload);const result=await dialog.showOpenDialog(mainWindow!,{title:'Importar vendas, comissões e custos',properties:['openFile'],filters:[{name:'Planilha CSV',extensions:['csv','txt']}]});if(result.canceled)return null;const text=await fs.readFile(result.filePaths[0],'utf8');return requireFinancial().importCsv(value.profileId,text,'csv')});
  handle('pipeline:enqueue',(_e,payload)=>{const value=z.object({profileId:z.string().uuid(),type:z.enum(['CONTENT_GENERATE','VOICE_GENERATE','VIDEO_PROJECT','DISTRIBUTE']),input:z.unknown(),runAt:z.string().datetime().optional()}).parse(payload);return requireQueue().queue.add(value.profileId,value.type,{profileId:value.profileId,input:value.input},value.runAt?new Date(value.runAt):new Date())});
  handle('content:create',async(_e,payload)=>{const value=contentSchema.parse(payload);return requireContents().generate(await activeProfileId(),{...value,template:'Problema e solução',variants:1})});
  handle('content:review',async(_e,payload)=>{const value=reviewSchema.parse(payload);return requireContents().review(await activeProfileId(),value.id,value.decision,value.note)});
  handle('backup:create',async()=>{if(!client||!backupManager)throw new Error('Banco ainda indisponível');const result=await dialog.showSaveDialog(mainWindow!,{title:'Salvar backup do Jumper',defaultPath:`jumper-backup-${new Date().toISOString().slice(0,10)}.db`,filters:[{name:'Backup SQLite',extensions:['db']}]});if(result.canceled||!result.filePath)return null;return backupManager.create(client,result.filePath)});
  handle('backup:restore',async()=>{if(!backupManager)throw new Error('Recuperação ainda indisponível');const result=await dialog.showOpenDialog(mainWindow!,{title:'Restaurar backup do Jumper',properties:['openFile'],filters:[{name:'Backup SQLite',extensions:['db']}]});if(result.canceled)return null;return backupManager.stageRestore(result.filePaths[0])});
}

function installSecurityPolicy(){session.defaultSession.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,'Content-Security-Policy':[process.env.VITE_DEV_SERVER_URL?"default-src 'self' http://localhost:5173 ws://localhost:5173; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' http://localhost:5173 ws://localhost:5173":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'"]}}))}
function createWindow(userData:string){const state=new WindowStateStore(path.join(userData,'window-state.json'));const bounds=state.load();const win=new BrowserWindow({width:bounds.width,height:bounds.height,x:bounds.x,y:bounds.y,minWidth:1080,minHeight:700,show:false,backgroundColor:'#f6f7fb',title:'Jumper',webPreferences:{preload:path.join(__dirname,'../preload/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});mainWindow=win;win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,url)=>{const allowed=process.env.VITE_DEV_SERVER_URL?url.startsWith(process.env.VITE_DEV_SERVER_URL):url.startsWith('file://');if(!allowed)event.preventDefault()});let saveTimer:ReturnType<typeof setTimeout>|undefined;const save=()=>{clearTimeout(saveTimer);saveTimer=setTimeout(()=>{const current=win.getBounds();state.save({...current,maximized:win.isMaximized()})},300)};win.on('resize',save);win.on('move',save);win.on('close',()=>{clearTimeout(saveTimer);const current=win.getBounds();state.save({...current,maximized:win.isMaximized()})});win.once('ready-to-show',()=>{if(bounds.maximized)win.maximize();win.show()});return win}

async function bootstrap(){
  const userData=app.getPath('userData');logger=new FileLogger(path.join(userData,'logs','jumper.log'));lifecycle=new LifecycleMarker(userData);startupState.previousCrash=lifecycle.begin().previousCrash;
  logger.info('Inicialização iniciada',{version:app.getVersion(),previousCrash:startupState.previousCrash});installSecurityPolicy();registerIpc();const win=createWindow(userData);
  if(process.env.VITE_DEV_SERVER_URL)await win.loadURL(process.env.VITE_DEV_SERVER_URL);else await win.loadFile(path.join(__dirname,'../../dist/index.html'));
  try{
    const dbPath=path.join(userData,'jumper.db');backupManager=new BackupManager(dbPath);startupState.restored=await backupManager.applyPending();const opened=await openDatabase(dbPath);client=opened.client;
    profileService=new ProfileService(opened.db);await profileService.ensureDefault();setupService=new SetupService(profileService);healthService=new HealthService(opened.client,profileService,userData,()=>safeStorage.isEncryptionAvailable());
    const activeProfile=async()=>profileService?(await profileService.active())?.id??null:null;
    productService=new ProductService(opened.db,activeProfile);offerService=new OfferService(opened.db,activeProfile);trackingLinkService=new TrackingLinkService(opened.db);campaignService=new CampaignService(opened.db);contentService=new ContentService(opened.db);
    const protectionAvailable=safeStorage.isEncryptionAvailable();if(protectionAvailable){const probe='jumper-safe-storage-probe';if(safeStorage.decryptString(safeStorage.encryptString(probe))!==probe)throw new Error('A proteção de credenciais do Windows falhou no autoteste');logger.info('Autoteste do cofre concluído',{vaultProtection:'available'})}else logger.warn('Proteção do cofre indisponível; segredos não poderão ser gravados',{vaultProtection:'unavailable'});
    const vault=new FileCredentialVault(path.join(userData,'vault'),{available:()=>safeStorage.isEncryptionAvailable(),encrypt:value=>safeStorage.encryptString(value),decrypt:value=>safeStorage.decryptString(value)});credentialService=new CredentialService(vault,profileService);
    budgetService=new BudgetService(opened.db);marketplaceService=new MarketplaceService(credentialService,profileService,productService);minerService=new MinerService(opened.db,marketplaceService,productService);mediaService=new MediaService(opened.db,credentialService,path.join(userData,'media'),undefined,new ElectronCanvasVideoRenderer(),budgetService);distributionService=new DistributionService(opened.db,path.join(userData,'exports'),path.join(userData,'media'),credentialService,profileService);financialService=new FinancialService(opened.db);conversionSyncService=new ConversionSyncService(opened.db,marketplaceService,financialService);auditService=new AuditService(opened.db);
    queueStore=new SqliteQueueStore(opened.db);queue=new PersistentQueue(queueStore);
    queue.register('MINER_RUN',async payload=>{const value=z.object({profileId:z.string().uuid(),ruleId:z.string().uuid()}).parse(payload);await requireMiner().run(value.profileId,value.ruleId)});
    queue.register('CONTENT_GENERATE',async payload=>{const value=z.object({profileId:z.string().uuid(),input:z.unknown()}).parse(payload),created=await requireContents().generate(value.profileId,value.input),campaign=created[0]?(await requireCampaigns().list(value.profileId)).find(item=>item.id===created[0].campaignId):undefined;if(campaign)for(const job of planAutomaticPipeline(campaign,created))await requireQueue().queue.add(value.profileId,job.type,{profileId:value.profileId,input:job.input},job.runAt)});
    queue.register('VOICE_GENERATE',async payload=>{const value=z.object({profileId:z.string().uuid(),input:z.object({contentId:z.string().uuid(),config:z.unknown().optional()})}).parse(payload);await requireMedia().generateVoice(value.profileId,value.input.contentId,value.input.config)});
    queue.register('VIDEO_PROJECT',async payload=>{const value=z.object({profileId:z.string().uuid(),input:z.object({contentId:z.string().uuid()})}).parse(payload);await requireMedia().createVideoProject(value.profileId,value.input.contentId)});
    queue.register('DISTRIBUTE',async payload=>{const value=z.object({profileId:z.string().uuid(),input:z.unknown()}).parse(payload),record=await requireDistribution().distribute(value.profileId,value.input);if(record.status==='PENDING'&&record.adapter==='tiktok-content-posting-v2')await requireQueue().queue.add(value.profileId,'DISTRIBUTION_STATUS',{profileId:value.profileId,distributionId:record.id,pollAttempt:0},new Date(Date.now()+30_000))});
    queue.register('DISTRIBUTION_STATUS',async payload=>{const value=z.object({profileId:z.string().uuid(),distributionId:z.string().uuid(),pollAttempt:z.number().int().min(0).max(120)}).parse(payload),record=await requireDistribution().refreshPublication(value.profileId,value.distributionId);if(record.status==='PENDING'&&value.pollAttempt<119)await requireQueue().queue.add(value.profileId,'DISTRIBUTION_STATUS',{...value,pollAttempt:value.pollAttempt+1},new Date(Date.now()+30_000))});
    queue.register('SHOPEE_SYNC_CONVERSIONS',async payload=>{const value=z.object({profileId:z.string().uuid(),from:z.string().datetime().optional(),to:z.string().datetime().optional(),recurring:z.boolean().default(false)}).parse(payload),to=value.to?new Date(value.to):new Date(),from=value.from?new Date(value.from):new Date(to.getTime()-30*24*60*60*1000);await requireConversionSync().sync(value.profileId,from,to);if(value.recurring){const pending=(await requireQueue().store.list(value.profileId,200)).find(job=>job.type==='SHOPEE_SYNC_CONVERSIONS'&&job.status==='PENDING');if(!pending)await requireQueue().queue.add(value.profileId,'SHOPEE_SYNC_CONVERSIONS',{profileId:value.profileId,recurring:true},new Date(Date.now()+24*60*60*1000))}});
    queueWorker=new QueueWorker(queue,1500,5,error=>logger.error('Worker da fila falhou',error));await queueWorker.start();logger.info('Worker da fila iniciado',{handlers:['MINER_RUN','CONTENT_GENERATE','VOICE_GENERATE','VIDEO_PROJECT','DISTRIBUTE','DISTRIBUTION_STATUS','SHOPEE_SYNC_CONVERSIONS']});
    const minerScheduler=new MinerScheduler(profileService,minerService,queue,queueStore);const schedule=()=>minerScheduler.tick().then(count=>{if(count)logger.info('Regras recorrentes de mineração agendadas',{count})}).catch(error=>logger.error('Agendador de mineração falhou',error));await schedule();minerScheduleTimer=setInterval(()=>void schedule(),60_000);
    service=new JumperService(opened.db,profileService,financialService,healthService);startupState={...startupState,status:'ready',message:'Jumper pronto'};logger.info('Inicialização concluída',{restored:startupState.restored,vaultProtection:protectionAvailable?'available':'unavailable'});win.webContents.send('app:status-changed',startupState);
    for(const deepLink of process.argv.filter(arg=>arg.startsWith('jumper://')))await handleDeepLink(deepLink);
  }catch(error){startupState={...startupState,status:'error',message:error instanceof Error?error.message:'Falha desconhecida ao iniciar'};logger.error('Falha fatal na inicialização',error);win.webContents.send('app:status-changed',startupState)}
}

async function handleDeepLink(value:string){try{const url=new URL(value);if(url.protocol!=='jumper:'||url.hostname!=='track')throw new Error('Link interno inválido');const slug=url.pathname.replace(/^\//,'');const result=await requireTrackingLinks().resolveAndRecord(slug,{visitorSeed:randomUUID(),userAgent:'jumper-protocol-handler'});await shell.openExternal(result.destinationUrl)}catch(error){logger?.error('Falha ao processar link de rastreamento',error)}}

const hasLock=app.requestSingleInstanceLock();
if(!hasLock){app.quit()}else{
  app.setAppUserModelId('br.com.jumper.desktop');
  if(app.isPackaged)app.setAsDefaultProtocolClient('jumper');
  app.on('second-instance',(_event,commandLine)=>{for(const deepLink of commandLine.filter(arg=>arg.startsWith('jumper://')))void handleDeepLink(deepLink);if(!mainWindow)return;if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus()});
  app.whenReady().then(bootstrap).catch(error=>{logger?.error('Bootstrap não tratado',error);dialog.showErrorBox('Jumper não iniciou',error instanceof Error?error.message:'Falha desconhecida');app.quit()});
  app.on('activate',()=>{if(mainWindow){mainWindow.show();mainWindow.focus()}});
  app.on('before-quit',()=>{try{queueWorker?.stop();if(minerScheduleTimer)clearInterval(minerScheduleTimer);lifecycle?.end();client?.close()}catch{}});
  app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
  process.on('uncaughtException',error=>logger?.error('Exceção não tratada',error));
  process.on('unhandledRejection',error=>logger?.error('Promise rejeitada sem tratamento',error));
}
