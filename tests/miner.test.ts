import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../core/db/database';
import type { Product } from '../core/domain/types';
import { MinerService } from '../core/services/miner-service';
import { ProductService } from '../core/services/product-service';
import { ProfileService } from '../core/services/profile-service';

const dirs:string[]=[];
afterEach(async()=>{await new Promise(resolve=>setTimeout(resolve,100));for(const dir of dirs.splice(0)){try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}});
const candidate=(id:string,changes:Partial<Product>={}):Product=>({id,profileId:'unassigned',marketplace:'Shopee',externalId:id,title:`Produto ${id}`,description:'Teste',category:'Casa',seller:'Loja',brand:null,productUrl:`https://shopee.com.br/${id}`,imageUrls:[],videoUrls:[],rating:4.8,ratingCount:200,soldCount:5000,price:50,originalPrice:70,currency:'BRL',stock:10,commission:8,commissionRate:16,shipping:null,status:'PENDING',score:null,source:'test-adapter',dataQuality:1,lastCheckedAt:null,createdAt:'2026-01-01',updatedAt:'2026-01-01',...changes});

async function fixture(results:Product[]){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jumper-miner-'));dirs.push(dir);
  const opened=await openDatabase(path.join(dir,'db.sqlite')),profiles=new ProfileService(opened.db),profile=await profiles.ensureDefault(),products=new ProductService(opened.db);
  const marketplace={searchShopee:async()=>results};
  return{...opened,profile,products,miner:new MinerService(opened.db,marketplace,products)};
}

describe('Miner Engine',()=>{
  it('filtra candidatos, salva histórico e aprova somente os aceitos',async()=>{
    const f=await fixture([candidate('bom'),candidate('ruim',{commissionRate:2,rating:2.5,soldCount:10})]);
    const rule=await f.miner.createRule(f.profile.id,{name:'Casa rentável',query:'organizador',minScore:30,minCommissionRate:10,minRating:4,minSoldCount:100,requiredStock:true,autoApprove:true,maxResults:10});
    const run=await f.miner.run(f.profile.id,rule.id);
    expect(run).toMatchObject({status:'COMPLETED',found:2,accepted:1,rejected:1});
    const products=await f.products.list(undefined,f.profile.id);expect(products).toHaveLength(1);expect(products[0].status).toBe('APPROVED');
    const items=await f.miner.runItems(f.profile.id,run.id);expect(items).toHaveLength(2);expect(items.find(item=>item.decision==='REJECTED')?.reasons.length).toBeGreaterThan(0);
    f.client.close();
  });

  it('impede regra e histórico de atravessarem perfis',async()=>{
    const f=await fixture([candidate('x')]);const profiles=new ProfileService(f.db);const other=await profiles.create({name:'Outra operação',country:'BR',language:'pt-BR',currency:'BRL',timezone:'America/Sao_Paulo',mode:'ASSISTED'});
    const rule=await f.miner.createRule(f.profile.id,{name:'Perfil um',query:'casa'});
    expect(await f.miner.listRules(other.id)).toHaveLength(0);
    await expect(f.miner.run(other.id,rule.id)).rejects.toThrow('neste perfil');
    f.client.close();
  });

  it('registra falha sem vazar credencial',async()=>{
    const f=await fixture([]);const failing=new MinerService(f.db,{searchShopee:async()=>{throw new Error('Authorization secret=abc123')}},f.products);const rule=await failing.createRule(f.profile.id,{name:'Falha segura',query:'teste'});
    await expect(failing.run(f.profile.id,rule.id)).rejects.not.toThrow('abc123');
    const [run]=await failing.listRuns(f.profile.id);expect(run.status).toBe('FAILED');expect(run.error).not.toContain('abc123');
    const [updatedRule]=await failing.listRules(f.profile.id);expect(updatedRule.lastRunAt).not.toBeNull();
    f.client.close();
  });
});

describe('isolamento do Product Engine',()=>it('deduplica dentro do perfil sem misturar operações',async()=>{
  const f=await fixture([]),input=candidate('mesmo');
  await f.products.upsert(input,'perfil-a');await f.products.upsert(input,'perfil-b');
  expect(await f.products.list(undefined,'perfil-a')).toHaveLength(1);expect(await f.products.list(undefined,'perfil-b')).toHaveLength(1);
  f.client.close();
}));
