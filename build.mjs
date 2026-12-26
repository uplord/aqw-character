import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
await mkdir('dist',{recursive:true});
for(const file of ['profile.js','renderer.js','canvas-preview.js','app.js','style.css','character-body.swf','poses.json']){
 await copyFile('public/'+file,'dist/'+file);
}
const page=await readFile('public/index.html','utf8');
await writeFile('dist/index.html',page.replace('__VIEWER_TOKEN__','netlify-viewer').replace('id="direct-aqw"','id="direct-aqw" checked'));
// Both functions are bundled from this deployment's private key file.
await writeFile('netlify/generated-key.mjs','export default "'+randomBytes(32).toString('hex')+'";\n',{mode:0o600});
console.log('Viewer built in dist. Ready for Netlify Functions packaging.');
