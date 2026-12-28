import { readApiResponse, type FetchLike } from './social-http';

export interface WhatsAppGroup{id:string;subject:string;created_at?:string}
export class WhatsAppGroupsClient{
  constructor(private readonly accessToken:string,private readonly phoneNumberId:string,private readonly fetcher:FetchLike=fetch,private readonly apiVersion='v24.0',private readonly baseUrl='https://graph.facebook.com'){}
  private url(path:string){return `${this.baseUrl}/${this.apiVersion}/${path}`}
  private headers(){return{Authorization:`Bearer ${this.accessToken}`,'Content-Type':'application/json'}}
  async listGroups(){const response=await this.fetcher(this.url(`${this.phoneNumberId}/groups?limit=100`),{headers:this.headers()});const result=await readApiResponse<{data?:{groups?:WhatsAppGroup[]}|WhatsAppGroup[]}>(response,'WhatsApp');return Array.isArray(result.data)?result.data:result.data?.groups??[]}
  async sendGroupText(groupId:string,text:string){
    if(!/^\d{5,80}$/.test(groupId))throw new Error('Identificador de grupo WhatsApp inválido.');
    const response=await this.fetcher(this.url(`${this.phoneNumberId}/messages`),{method:'POST',headers:this.headers(),body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'group',to:groupId,type:'text',text:{body:text.slice(0,4096),preview_url:true}})});
    const result=await readApiResponse<{messages?:Array<{id:string}>}>(response,'WhatsApp');const id=result.messages?.[0]?.id;if(!id)throw new Error('WhatsApp não retornou o identificador da mensagem.');return{externalId:id,status:'PUBLISHED' as const};
  }
}

