const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

// This identifier is public. Only the isolated Spark web app is a valid target.
const projectId = 'ironlog-coach-2607';
const appId = '1:235095929877:web:216cd3d4e7c1b6d6838a1c';

function validate(web) {
  if (web.projectId !== projectId || web.authDomain !== projectId + '.firebaseapp.com' ||
      web.appId !== appId || !/^AIza[\w-]{35}$/.test(web.apiKey)) throw Error('Incorrect coaching project or web app');
  return { projectId, appId, authDomain:web.authDomain, apiKey:web.apiKey };
}
module.exports = {projectId,validate};

if (require.main === module) {
  if (process.env.IRONLOG_COACHING !== '1') throw Error('Coaching disabled.');
  const cli = (tool,args) => execFileSync(tool,args,{encoding:'utf8',stdio:['ignore','pipe','ignore']});
  if (cli('gcloud',['billing','projects','describe',projectId,'--format=value(billingEnabled)']).trim() !== 'False')
    throw Error('Cannot verify free-plan billing status');
  const web = validate(JSON.parse(cli('firebase',['apps:sdkconfig','WEB',appId,'--project',projectId,'--json','--non-interactive'])).result.sdkConfig);
  const dir = path.resolve(__dirname,'../.firebase',projectId);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'web-config.json'),JSON.stringify(web),{mode:0o600});
  console.log('Verified the isolated coaching web app and disabled billing.');
}
