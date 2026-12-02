import {appendFileSync} from 'node:fs';
const realFetch=globalThis.fetch;
globalThis.fetch=(url,options)=>{
  if (url!=='https://api.resend.com/emails') return realFetch(url,options);
  appendFileSync(process.env.TEST_MAILBOX,options.body+'\n');
  return Promise.resolve(new Response('{}',{status:200}));
};
