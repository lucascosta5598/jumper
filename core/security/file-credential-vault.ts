import{createHash}from'node:crypto';import fs from'node:fs/promises';import path from'node:path';import type{CredentialVault}from'../adapters/contracts';
export interface SecretProtector{available():boolean;encrypt(value:string):Buffer;decrypt(value:Buffer):string}
const validSegment=/^[a-zA-Z0-9._:-]{1,160}$/;
export class FileCredentialVault implements CredentialVault{constructor(private readonly directory:string,private readonly protector:SecretProtector){}
async set(profileId:string,key:string,value:string){this.validate(profileId,key);if(!value)throw new Error('O segredo não pode ser vazio');if(!this.protector.available())throw new Error('A proteção de credenciais do Windows não está disponível');const destination=this.file(profileId,key);await fs.mkdir(path.dirname(destination),{recursive:true});const temp=`${destination}.tmp`;await fs.writeFile(temp,this.protector.encrypt(value),{mode:0o600});await fs.rename(temp,destination)}
async get(profileId:string,key:string){this.validate(profileId,key);try{return this.protector.decrypt(await fs.readFile(this.file(profileId,key)))}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw new Error('Não foi possível descriptografar a credencial neste usuário do Windows')}}
async delete(profileId:string,key:string){this.validate(profileId,key);await fs.rm(this.file(profileId,key),{force:true})}
storageRef(profileId:string,key:string){this.validate(profileId,key);return`vault://${createHash('sha256').update(`${profileId}\0${key}`).digest('hex')}`}
private file(profileId:string,key:string){const name=createHash('sha256').update(`${profileId}\0${key}`).digest('hex');return path.join(this.directory,profileId,`${name}.bin`)}
private validate(profileId:string,key:string){if(!validSegment.test(profileId)||!validSegment.test(key))throw new Error('Identificador de credencial inválido')}}
