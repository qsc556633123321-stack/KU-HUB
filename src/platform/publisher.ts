import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createWriteStream} from 'node:fs'
import {mkdtemp,rm} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {Readable} from 'node:stream'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStoredFile, StorageValidationError} from './storage'

export async function verifyApk(key:string,product:string){
 const cert=JSON.parse(process.env.KU_APK_CERTS||'{}')[product]
 const binary=process.env.KU_APKSIGNER
 if(!binary||typeof cert!=='string'||!/^[a-f0-9]{64}$/i.test(cert))throw new StorageValidationError('未設定產品 APK 發行者或驗證工具。',409)
 const dir=await mkdtemp(join(tmpdir(),'ku-apk-'))
 try{
 const path=join(dir,'release.apk')
 await pipeline(Readable.fromWeb(await openStoredFile(key) as import('node:stream/web').ReadableStream<Uint8Array>),createWriteStream(path,{flags:'wx',mode:0o600}))
 const {stdout}=await promisify(execFile)(binary,['verify','--verbose','--print-certs',path],{windowsHide:true,timeout:60000,maxBuffer:65536})
 const signers=[...stdout.matchAll(/^Signer #\d+ certificate SHA-256 digest:\s*([a-f\d]{64})\s*$/gim)]
 if(signers.length!==1||signers[0][1].toLowerCase()!==cert.toLowerCase()||!/^Verified using v(?:2|3(?:\.1)?) scheme.*: true\s*$/m.test(stdout))throw Error()
 return cert.toLowerCase()
 }catch{throw new StorageValidationError('APK 未通過簽章與發行者驗證。',409)}
 finally{await rm(dir,{recursive:true,force:true})}
}
