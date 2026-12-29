import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildImageRequest} from '../shared/request.ts';
import {parseImageResponse} from '../shared/response.ts';
const make = (args={},sources={}) => buildImageRequest({prompt:'cup',...args},{model:'test'},sources);
test('transparent PNG generation',async()=>{
 const r=await make({transparent_background:true});
 assert.equal(r.operation,'generations'); assert.equal(r.format,'png'); assert.equal(r.body.background,'transparent');
});
test('five session references',async()=>{
 const r=await make({}, {selected:async()=>Array(5).fill('data:image/png;base64,QQ==')});
 assert.equal(r.operation,'edits');assert.equal(r.body.images.length,5);
});
test('recent conversation',async()=>{
 const r=await make({num_last_images_to_include:1},{history:()=>[{content:[{type:'image',mimeType:'image/png',data:'QQ=='}]}]});
 assert.equal(r.body.images[0].image_url,'data:image/png;base64,QQ==');
});
test('reject mixed references',()=>assert.rejects(make({referenced_image_paths:['x'],num_last_images_to_include:1}),/only one/));
test('reject six references before reading files',()=>assert.rejects(make({referenced_image_paths:Array(6).fill('x')}),/at most 5/));
test('reject invalid local image',()=>assert.rejects(make({referenced_image_paths:['x']},{readLocal:async()=>Buffer.from('bad')}),/must be PNG/));
test('quota response does not leak body',()=>assert.throws(()=>parseImageResponse({status:429,text:'private'}),/^Error: Image generation failed: HTTP 429 \(quota or rate limit; do not retry automatically\)$/));
test('successful but unreadable response not replayed',()=>assert.throws(()=>parseImageResponse({status:200,text:'invalid'}),/Do not replay/));
