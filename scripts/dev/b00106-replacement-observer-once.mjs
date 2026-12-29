// No caller-selected target, secrets, payload, DB client, or execution mode.
import {readReplacementArchiveWithExpandedScope} from './b00106-replacement-archive-reader.mjs';
try{
 if(process.argv.length!==2)throw Error('NO_CALLER_INPUT');
 console.log(JSON.stringify(await readReplacementArchiveWithExpandedScope()));
}catch{
 // Never print driver errors, credential data, raw records or stack traces.
 console.error('B00106_REPLACEMENT_ONESHOT_NO_GO');process.exitCode=2;
}
