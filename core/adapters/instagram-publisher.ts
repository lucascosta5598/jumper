import { readApiResponse, type FetchLike } from './social-http';

export class InstagramPublisherClient{
  constructor(private readonly accessToken:string,private readonly igUserId:string,private readonly fetcher:FetchLike=fetch,private readonly apiVersion='v24.0',private readonly baseUrl='https://graph.instagram.com',private readonly wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))){}
  private url(path:string){return `${this.baseUrl}/${this.apiVersion}/${path}`}
  async health(){const response=await this.fetcher(`${this.url(this.igUserId)}?fields=id,username`,{headers:{Authorization:`Bearer ${this.accessToken}`}});return readApiResponse<{id:string;username?:string}>(response,'Instagram')}
  async publishHostedReel(input:{videoUrl:string;caption:string;shareToFeed?:boolean}){
    const source=new URL(input.videoUrl);if(source.protocol!=='https:')throw new Error('Instagram exige uma URL HTTPS pública para o vídeo.');
    const createBody=new URLSearchParams({media_type:'REELS',video_url:source.toString(),caption:input.caption.slice(0,2200),share_to_feed:String(input.shareToFeed??true)});
    const created=await readApiResponse<{id:string}>(await this.fetcher(this.url(`${this.igUserId}/media`),{method:'POST',headers:{Authorization:`Bearer ${this.accessToken}`,'Content-Type':'application/x-www-form-urlencoded'},body:createBody}),'Instagram');
    if(!created.id)throw new Error('Instagram não retornou o container da publicação.');
    for(let attempt=0;attempt<30;attempt++){
      const state=await readApiResponse<{status_code?:string}>(await this.fetcher(`${this.url(created.id)}?fields=status_code`,{headers:{Authorization:`Bearer ${this.accessToken}`}}),'Instagram');
      if(state.status_code==='FINISHED')break;
      if(state.status_code==='ERROR'||state.status_code==='EXPIRED')throw new Error(`Instagram recusou o container (${state.status_code}).`);
      if(attempt===29)throw new Error('Instagram não terminou de processar o vídeo no tempo esperado.');
      await this.wait(2000);
    }
    const body=new URLSearchParams({creation_id:created.id});
    const published=await readApiResponse<{id:string}>(await this.fetcher(this.url(`${this.igUserId}/media_publish`),{method:'POST',headers:{Authorization:`Bearer ${this.accessToken}`,'Content-Type':'application/x-www-form-urlencoded'},body}),'Instagram');
    if(!published.id)throw new Error('Instagram não confirmou a publicação.');return{externalId:published.id,status:'PUBLISHED' as const};
  }
}

