import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShopeeAffiliateAdapter, ShopeeAffiliateClient } from '../core/adapters/shopee-affiliate';
import { openDatabase } from '../core/db/database';
import { ProfileService } from '../core/services/profile-service';
import { FinancialService } from '../core/services/financial-service';
import { ConversionSyncService } from '../core/services/conversion-sync-service';

const dirs:string[]=[];
afterEach(async()=>{await new Promise(resolve=>setTimeout(resolve,120));for(const dir of dirs.splice(0)){try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}});

describe('Robô oficial de conversões Shopee',()=>{
  it('pagina e normaliza pedidos da resposta GraphQL oficial',async()=>{
    let page=0;
    const fetcher=vi.fn(async(_input:string|URL,_init?:RequestInit)=>{
      page++;
      return new Response(JSON.stringify({data:{conversionReport:{nodes:[{conversionId:String(page),purchaseTime:1700000000,totalCommission:'4.50',utmContent:'instagram|campanha-a',orders:[{orderId:`o${page}`,orderStatus:page===1?'COMPLETED':'PENDING',items:[{itemId:'42',itemName:'Produto',itemPrice:'20.00',qty:2,itemTotalCommission:'4.50'}]}]}],pageInfo:{limit:100,hasNextPage:page===1,scrollId:page===1?'next-page':null}}}}),{status:200});
    });
    const adapter=new ShopeeAffiliateAdapter(new ShopeeAffiliateClient({appId:'app',secret:'secret'},fetcher,'https://official.test/graphql'));
    const result=await adapter.conversionReport(new Date('2023-11-01T00:00:00Z'),new Date('2023-11-30T00:00:00Z'));
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({conversionId:'1',totalCommission:4.5,utmContent:['instagram','campanha-a'],orders:[{orderId:'o1',status:'COMPLETED',grossAmount:40,commission:4.5,itemIds:['42']}]});
    const secondBody=JSON.parse(String(fetcher.mock.calls[1][1]?.body));
    expect(secondBody.variables.scrollId).toBe('next-page');
  });

  it('persiste venda e comissão, atualiza sem duplicar e respeita status',async()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jumper-conversion-'));dirs.push(dir);
    const opened=await openDatabase(path.join(dir,'db.sqlite')),profile=await new ProfileService(opened.db).ensureDefault(),financial=new FinancialService(opened.db);
    const marketplace={conversionReport:vi.fn(async()=>[{conversionId:'c1',purchaseTime:'2026-08-10T12:00:00.000Z',totalCommission:10,utmContent:['social'],orders:[{orderId:'order-1',status:'PENDING',grossAmount:100,commission:10,itemIds:[]}]}])};
    const sync=new ConversionSyncService(opened.db,marketplace as never,financial);
    expect(await sync.sync(profile.id,new Date('2026-08-01'),new Date('2026-08-20'))).toMatchObject({conversions:1,orders:1,created:2});
    marketplace.conversionReport.mockResolvedValue([{conversionId:'c1',purchaseTime:'2026-08-10T12:00:00.000Z',totalCommission:10,utmContent:['social'],orders:[{orderId:'order-1',status:'COMPLETED',grossAmount:100,commission:10,itemIds:[]}]}]);
    expect(await sync.sync(profile.id,new Date('2026-08-01'),new Date('2026-08-20'))).toMatchObject({created:0,updated:2});
    const rows=await financial.list(profile.id);
    expect(rows).toHaveLength(2);expect(rows.every(row=>row.status==='CONFIRMED')).toBe(true);expect((await financial.analytics(profile.id)).profit).toBe(10);
    opened.client.close();
  });
});
