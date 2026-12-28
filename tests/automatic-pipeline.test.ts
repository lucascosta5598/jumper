import { describe, expect, it } from 'vitest';
import type { Campaign, ContentItem } from '../core/domain/types';
import { planAutomaticPipeline } from '../core/services/automatic-pipeline';

const campaign={
  id:'campaign-1',profileId:'profile-1',name:'Automática',status:'RUNNING',objective:'Vendas',
  channels:['TikTok','WhatsApp'],approvalMode:'AUTOMATIC',contentBudget:100,generationBudget:20,
  createdAt:'2026-08-22T00:00:00.000Z',updatedAt:'2026-08-22T00:00:00.000Z'
} satisfies Campaign;
const content={
  id:'content-1',campaignId:campaign.id,productId:'product-1',template:'Oferta',hook:'Gancho',script:'Roteiro',
  caption:'Legenda',cta:'Compre',disclosure:'Publicidade',version:1,status:'APPROVED',
  createdAt:'2026-08-22T00:00:00.000Z',updatedAt:'2026-08-22T00:00:00.000Z'
} satisfies ContentItem;

describe('planejamento do modo automático',()=>{
  it('encadeia voz, vídeo e uma distribuição por canal',()=>{
    const jobs=planAutomaticPipeline(campaign,[content],new Date('2026-08-22T12:00:00.000Z'));
    expect(jobs.map(job=>job.type)).toEqual(['VOICE_GENERATE','VIDEO_PROJECT','DISTRIBUTE','DISTRIBUTE']);
    expect(jobs.map(job=>job.input)).toEqual([
      {contentId:content.id},{contentId:content.id},
      {contentId:content.id,channel:'TikTok',mode:'EXPORT'},
      {contentId:content.id,channel:'WhatsApp',mode:'PUBLISH'}
    ]);
    expect(jobs.every((job,index)=>index===0||job.runAt>jobs[index-1].runAt)).toBe(true);
  });

  it('não automatiza campanha assistida, pausada ou conteúdo sem aprovação',()=>{
    expect(planAutomaticPipeline({...campaign,approvalMode:'ASSISTED'},[content])).toEqual([]);
    expect(planAutomaticPipeline({...campaign,status:'PAUSED'},[content])).toEqual([]);
    expect(planAutomaticPipeline(campaign,[{...content,status:'REVIEW'}])).toEqual([]);
  });
});
