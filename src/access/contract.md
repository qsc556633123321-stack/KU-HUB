All action data include product slug unless list. UUIDs except slug/key. starts,ends ISO strings optional. camelCase INPUT, snake_case SQL OUTPUT. admin must pass reason text 1-300 unless list/explain. 
ADMIN
list {} => {products,features,plans,subscriptions,licenses,devices,programs,applications,audits} arrays. plans.id is plan version uuid. 
feature {key,name,description?,category?,development:'ready'|'building',testing:'passed'|'pending',deployment:'live'|'offline',publication:'public'|'private',mode:'off'|'developer'|'internal'|'members'|'beta'|'plan'|'public',members?:uuid[],devices?:uuid[],platforms?:string[],groups?:string[],environment?:string,minVersion?,program?:uuid,rollout?:0..100,emergency?:boolean,upgrade?:boolean,starts?,ends?} upsert by product+key.
plan {key,name,features:string[],period:'monthly'|'yearly'|'lifetime'|'custom',price?,currency?,deviceLimit?:int,quota?:int,trialDays?:int,public?:boolean,available?:boolean} new version always, returns {id,...}
grant {member:uuid,plan?:uuid,feature?:key,group?:string,starts?,ends?} exactly one of plan/feature/group. 
subscription {id,status:'active'|'suspended'|'cancelled'|'revoked',ends?,plan?} 
issue {kind:'gift'|'single'|'limited'|'lifetime'|'test'|'internal'|'invite'|'enterprise',plan?:uuid,program?:uuid (invite only),member?,count?:int,uses?:int,days?:int,starts?,ends?} => {codes:string[]}
license {id,status:'active'|'suspended'|'revoked'}
program {id?,name,status:'draft'|'recruiting'|'active'|'closed'|'archived',platforms?:string[],channel:'beta'|'alpha'|'internal'|'development',capacity:int,public?:boolean,starts?,ends?}
review {ids:uuid[],status:'approved'|'waitlisted'|'revoked'}
reset {member} revoke all devices. revoke {id} one device.
explain {member,key,client?,platform?,version?,device?,environment?} => {allowed,reason}
MEMBER
dashboard => {products,licenses,subscriptions,devices,beta,plans,notifications} arrays. beta {id,name,status,application,channel,platforms,starts,ends}. 
mutate actions: redeem {code}, apply {program}, feedback {program,text}, trial {plan}, register {name,platform,version,publicKey (PEM Ed25519),signature (base64),nonce}, challenge {} => {nonce}, revoke {id}, rename {id,name}. Proof sign utf8 nonce, nonce scoped to product and member, 120s single use.
features returns [{key,name,description,category,allowed:boolean}] context {client,platform,version,environment,device?,signature?,nonce?} client mandatory, environment and platform derived server-side, device proof required if device-restricted. qualified accepts program UUID.
