import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto'
import {getPool} from '../platform/db'
import {open} from './grants'

// Only an operator can choose the upstream. Never contact a user-supplied URL.
export async function verifyFallback(member:string,id:string){
 const {rows:[link]}=await getPool().query("select c.id,c.secret,l.local_id from ku_links l join ku_clients c on c.id=l.verified_client and c.product=l.product where l.id=$1 and l.member_id=$2 and l.fallback and c.enabled and c.kind='web'",[id,member])
 if(!link)return false
 try{
 const endpoints=JSON.parse(process.env.KU_RECOVERY_ENDPOINTS||'{}')
 if(!Object.hasOwn(endpoints,link.id))return false
 const url=new URL(endpoints[link.id])
 if(url.protocol!=='https:'&&!(process.env.KU_ORIGIN?.startsWith('http://127.0.0.1:')&&url.protocol==='http:'&&url.hostname==='127.0.0.1'))return false
 const body=JSON.stringify({local:link.local_id,nonce:randomUUID(),client:link.id,at:Date.now()})
 const mac=(prefix:string)=>createHmac('sha256',open(link.secret)).update(prefix+body).digest('hex')
 const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(2500),headers:{'content-type':'application/json','x-ku-proof':mac('check:')},body})
 const proof=r.headers.get('x-ku-proof')
 return r.status===204&&!!proof&&proof.length===64&&timingSafeEqual(Buffer.from(proof),Buffer.from(mac('verified:')))
 }catch{return false}
}
