import { validateEvent } from './validation.ts';
const fixture = () => ({id:crypto.randomUUID(),visitor_id:crypto.randomUUID(),session_id:crypto.randomUUID(),event_type:'page_view',path:'/',target:'',referrer_host:'',first_touch:{},last_touch:{},is_test:false});
Deno.test('valid event and strict path allowlist',()=>{
  if(!validateEvent(fixture())) throw Error('rejected');
  for(const path of ['/shared/customer/','/?email=a@b.com','//evil.com','/case/nope/']) if(validateEvent({...fixture(),path})) throw Error('unsafe path accepted');
});
Deno.test('malformed IDs, unsupported actions and unsafe campaign values rejected',()=>{
  for(const override of [{id:'x'},{event_type:'booking'},{first_touch:{utm_source:'a@b.com'}},{last_touch:{secret:'x'}},{target:'https://evil.com/?email=a@b.com'}]) if(validateEvent({...fixture(),...override})) throw Error('unsafe input accepted');
});
Deno.test('score pages: page_view and booking_click accepted on /score/ and /score/r/ only',()=>{
  for(const path of ['/score/','/score/r/']) for(const [event_type,target] of [['page_view',''],['booking_click','/im-ivanmanfredi/30min']])
    if(!validateEvent({...fixture(),path,event_type,target})) throw Error(`rejected ${event_type} on ${path}`);
  for(const path of ['/score','/score/r','/score/r/?t=abc','/score/x/','/score/r/x/']) if(validateEvent({...fixture(),path})) throw Error(`unsafe path accepted: ${path}`);
});

Deno.test('blog and service pages accepted, junk blog paths rejected',()=>{
  for(const path of ['/blog/','/blog/linkedin-outreach-agency-pricing/','/case/arch/','/proof/','/ai-outbound-systems-for-agencies/'])
    if(!validateEvent({...fixture(),path})) throw Error(`rejected ${path}`);
  for(const path of ['/blog/x/y/','/blog/../','/blog/a?b=1/','/blog/UPPER/','/blog','/blog//']) if(validateEvent({...fixture(),path})) throw Error(`unsafe path accepted: ${path}`);
});

Deno.test('localhost referrer is marked as a test',()=>{
  const e=validateEvent({...fixture(),referrer_host:'127.0.0.1'}); if(!e||e.is_test!==true) throw Error('127.0.0.1 not marked test');
  const r=validateEvent({...fixture(),referrer_host:'www.linkedin.com'}); if(!r||r.is_test!==false) throw Error('real referrer marked test');
});
