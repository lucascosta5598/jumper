import { useEffect, useState } from 'react';
import { Check, Clock3, ListRestart, RefreshCw, RotateCcw, X } from 'lucide-react';
import type { Profile } from '../../core/domain/profile';
import type { QueueJob } from '../../core/domain/types';

const labels:Record<string,string>={PENDING:'Aguardando',RUNNING:'Executando',COMPLETED:'Concluída',FAILED:'Nova tentativa',DEAD:'Fila morta',CANCELLED:'Cancelada'};
const date=(value:string)=>new Date(value).toLocaleString('pt-BR');

export function QueueConsole(){
  const[profile,setProfile]=useState<Profile|null>(null),[jobs,setJobs]=useState<QueueJob[]>([]),[busy,setBusy]=useState<string|null>(null),[message,setMessage]=useState('');
  async function load(){const active=await window.jumper.profiles.active();setProfile(active);if(active)setJobs(await window.jumper.queue.list(active.id))}
  useEffect(()=>{load();const timer=setInterval(load,3000);return()=>clearInterval(timer)},[]);
  async function action(id:string,task:()=>Promise<unknown>){if(!profile)return;setBusy(id);try{await task();await load();setMessage('Fila atualizada.')}catch(error){setMessage(error instanceof Error?error.message:'Operação não concluída')}finally{setBusy(null)}}
  const active=jobs.filter(job=>['PENDING','RUNNING','FAILED'].includes(job.status)).length;
  return <section className="queue-section panel"><div className="panel-head"><div><span className="eyebrow">WORKER LOCAL</span><h3>Fila persistente <b className="queue-count">{active}</b></h3><p className="section-copy">Retentativas automáticas e recuperação após encerramento inesperado.</p></div><ListRestart/></div>{message&&<div className="queue-message"><Check/>{message}</div>}<div className="queue-list">{jobs.length===0?<p className="section-copy">A fila ainda não recebeu tarefas.</p>:jobs.slice(0,20).map(job=><div className="queue-row" key={job.id}><i className={`dot ${job.status==='COMPLETED'?'healthy':job.status==='DEAD'?'unavailable':job.status==='RUNNING'?'attention':''}`}/><div><strong>{job.type==='MINER_RUN'?'Mineração de produtos':job.type}</strong><small>{labels[job.status]??job.status} · tentativa {job.attempts}/{job.maxAttempts}</small></div><span><Clock3/>{date(job.runAt)}</span>{job.lastError&&<em title={job.lastError}>{job.lastError}</em>}<div>{['FAILED','DEAD','CANCELLED'].includes(job.status)&&<button className="icon" aria-label="Tentar novamente" title="Tentar novamente" disabled={busy!==null} onClick={()=>action(job.id,()=>window.jumper.queue.retry(profile!.id,job.id))}>{busy===job.id?<RefreshCw className="spin"/>:<RotateCcw/>}</button>}{['PENDING','FAILED'].includes(job.status)&&<button className="icon" aria-label="Cancelar tarefa" title="Cancelar" disabled={busy!==null} onClick={()=>action(job.id,()=>window.jumper.queue.cancel(profile!.id,job.id))}><X/></button>}</div></div>)}</div></section>
}
