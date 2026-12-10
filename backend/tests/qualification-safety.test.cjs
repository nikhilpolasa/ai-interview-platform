const{test}=require('node:test'),assert=require('node:assert/strict');const{options}=require('./qualify-live-voice.cjs');
test('live qualification is explicit and rejects credential-bearing or insecure remote origins',()=>{
 assert.equal(options(['--check']).live,false);assert.equal(options(['--live','--origin','https://practice.example.invalid']).live,true);
 for(const args of [[],['--check','--live'],['--live','--origin','http://remote.invalid'],['--live','--origin','https://user:secret@example.invalid'],['--live','--origin','https://example.invalid/?token=private'],['--live','--origin','https://example.invalid/#private'],['--live','--token','value'],['--unexpected','--live']])assert.throws(()=>options(args));
});
