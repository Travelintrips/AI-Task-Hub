import {readFileSync} from 'node:fs';
const keys = ['APPROVAL_READER_DB_HOST','APPROVAL_READER_DB_PORT',
  'APPROVAL_READER_DB_USER','APPROVAL_READER_DB_PASSWORD',
  'DB_CA_PEM','DB_CA_SHA256'].map(k=>'B00106_'+k);
const stop = () => { throw Error('READER_CONFIG_REJECTED') };
const dir = process.env.CREDENTIALS_DIRECTORY;
if (!/^\/run\/credentials\/b00106-(automated-review|bridge-qa-[a-zA-Z0-9]+)\.service$/.test(dir)) stop();
let data;
try {
  data = JSON.parse(readFileSync(dir+'/b00106-reader.json','utf8'));
} catch { stop() }
if (!data || Object.keys(data).length !== keys.length) stop();
for (const k of keys) {
  if (!Object.hasOwn(data,k) || typeof data[k] !== 'string' ||
      !data[k].trim() || data[k].includes('\0') || Object.hasOwn(process.env,k)) stop();
}
for (const k of keys) process.env[k] = data[k];
