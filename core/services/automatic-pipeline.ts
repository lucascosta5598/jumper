import type { Campaign, ContentItem } from '../domain/types';

export interface PlannedJob{type:'VOICE_GENERATE'|'VIDEO_PROJECT'|'DISTRIBUTE';input:Record<string,unknown>;runAt:Date}
export function planAutomaticPipeline(campaign:Campaign,items:ContentItem[],now=new Date()):PlannedJob[]{
  if(campaign.approvalMode!=='AUTOMATIC'||campaign.status!=='RUNNING')return[];
  const jobs:PlannedJob[]=[];let offset=0;
  for(const item of items.filter(value=>value.status==='APPROVED')){
    jobs.push({type:'VOICE_GENERATE',input:{contentId:item.id},runAt:new Date(now.getTime()+offset++)});
    jobs.push({type:'VIDEO_PROJECT',input:{contentId:item.id},runAt:new Date(now.getTime()+offset++)});
    for(const channel of campaign.channels)jobs.push({type:'DISTRIBUTE',input:{contentId:item.id,channel,mode:channel==='WhatsApp'?'PUBLISH':'EXPORT'},runAt:new Date(now.getTime()+offset++)});
  }
  return jobs;
}
