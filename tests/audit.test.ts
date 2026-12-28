import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../core/db/database';
import { AuditService } from '../core/services/audit-service';
import { ProfileService } from '../core/services/profile-service';

const directories:string[]=[];
afterEach(()=>{for(const directory of directories.splice(0))try{fs.rmSync(directory,{recursive:true,force:true})}catch{}});

describe('Auditoria operacional',()=>{
  it('lista somente eventos pertencentes ao perfil solicitado',async()=>{
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'jumper-audit-'));directories.push(directory);
    const opened=await openDatabase(path.join(directory,'db.sqlite')),profiles=new ProfileService(opened.db),first=await profiles.ensureDefault(),second=await profiles.create({name:'Segunda operação',country:'BR',language:'pt-BR',currency:'BRL',timezone:'America/Sao_Paulo',mode:'ASSISTED'}),audit=new AuditService(opened.db);
    await profiles.setSetting(first.id,'budget.daily',100);
    await profiles.setSetting(second.id,'budget.daily',200);
    const firstEvents=await audit.list(first.id),secondEvents=await audit.list(second.id);
    expect(firstEvents.some(event=>event.action==='PROFILE_SETTING_CHANGED')).toBe(true);
    expect(secondEvents.some(event=>event.action==='PROFILE_SETTING_CHANGED')).toBe(true);
    expect(firstEvents.every(event=>event.actorId===first.id||event.entityId===first.id||event.metadata.profileId===first.id)).toBe(true);
    expect(secondEvents.every(event=>event.actorId===second.id||event.entityId===second.id||event.metadata.profileId===second.id)).toBe(true);
    opened.client.close();
  });
});
