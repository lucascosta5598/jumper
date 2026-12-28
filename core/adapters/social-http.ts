export type FetchLike=(input:string|URL,init?:RequestInit)=>Promise<Response>;

export async function readApiResponse<T>(response:Response,service:string):Promise<T>{
  const text=await response.text();
  let value:unknown;
  try{value=text?JSON.parse(text):{}}catch{throw new Error(`${service} respondeu dados inválidos (HTTP ${response.status}).`)}
  if(!response.ok){
    const candidate=value as {error?:{message?:string;code?:string|number};message?:string};
    const message=candidate.error?.message??candidate.message??`HTTP ${response.status}`;
    throw new Error(`${service}: ${String(message).slice(0,500)}`);
  }
  return value as T;
}

