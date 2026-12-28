import fs from 'node:fs/promises';
import { readApiResponse, type FetchLike } from './social-http';

export type TikTokPrivacy='PUBLIC_TO_EVERYONE'|'MUTUAL_FOLLOW_FRIENDS'|'FOLLOWER_OF_CREATOR'|'SELF_ONLY';
export interface TikTokCreatorInfo{creator_username?:string;creator_nickname?:string;privacy_level_options:TikTokPrivacy[];comment_disabled:boolean;duet_disabled:boolean;stitch_disabled:boolean;max_video_post_duration_sec:number}
export interface TikTokPostStatus{status:'PROCESSING_UPLOAD'|'PROCESSING_DOWNLOAD'|'SEND_TO_USER_INBOX'|'PUBLISH_COMPLETE'|'FAILED';fail_reason?:string;publicaly_available_post_id?:Array<string|number>;uploaded_bytes?:number;downloaded_bytes?:number}
interface TikTokEnvelope<T>{data:T;error:{code:string;message:string;log_id?:string}}

export class TikTokPublisherClient{
  constructor(private readonly accessToken:string,private readonly fetcher:FetchLike=fetch,private readonly baseUrl='https://open.tiktokapis.com'){}

  private async request<T>(path:string,body:Record<string,unknown>){
    const response=await this.fetcher(`${this.baseUrl}${path}`,{method:'POST',headers:{Authorization:`Bearer ${this.accessToken}`,'Content-Type':'application/json; charset=UTF-8'},body:JSON.stringify(body)});
    const result=await readApiResponse<TikTokEnvelope<T>>(response,'TikTok');
    if(result.error?.code!=='ok')throw new Error(`TikTok: ${result.error?.message||result.error?.code||'falha não informada'}`);
    return result.data;
  }

  queryCreatorInfo(){return this.request<TikTokCreatorInfo>('/v2/post/publish/creator_info/query/',{})}

  async publishLocalVideo(input:{filePath:string;mimeType:string;title:string;privacyLevel:TikTokPrivacy;durationMs:number;consent:boolean}){
    if(!input.consent)throw new Error('TikTok exige consentimento explícito do operador para cada publicação.');
    const creator=await this.queryCreatorInfo();
    if(!creator.privacy_level_options.includes(input.privacyLevel))throw new Error('A privacidade escolhida não está disponível para esta conta TikTok.');
    if(input.durationMs>creator.max_video_post_duration_sec*1000)throw new Error('O vídeo ultrapassa a duração máxima permitida pela conta TikTok.');
    if(!['video/webm','video/mp4','video/quicktime'].includes(input.mimeType))throw new Error(`TikTok não aceita o formato ${input.mimeType}.`);
    const bytes=await fs.readFile(input.filePath),size=bytes.byteLength;
    if(size<1)throw new Error('O arquivo de vídeo está vazio.');
    const initialized=await this.request<{publish_id:string;upload_url:string}>('/v2/post/publish/video/init/',{
      post_info:{title:input.title.slice(0,2200),privacy_level:input.privacyLevel,disable_duet:creator.duet_disabled,disable_comment:creator.comment_disabled,disable_stitch:creator.stitch_disabled,brand_content_toggle:true,brand_organic_toggle:false,is_aigc:true},
      source_info:{source:'FILE_UPLOAD',video_size:size,chunk_size:size,total_chunk_count:1}
    });
    const upload=await this.fetcher(initialized.upload_url,{method:'PUT',headers:{'Content-Type':input.mimeType,'Content-Length':String(size),'Content-Range':`bytes 0-${size-1}/${size}`},body:new Uint8Array(bytes)});
    if(!upload.ok)throw new Error(`TikTok upload respondeu HTTP ${upload.status}.`);
    return{externalId:initialized.publish_id,status:'PENDING' as const};
  }

  status(publishId:string){return this.request<TikTokPostStatus>('/v2/post/publish/status/fetch/',{publish_id:publishId})}
}
