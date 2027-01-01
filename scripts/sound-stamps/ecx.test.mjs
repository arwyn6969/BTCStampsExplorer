import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../../static/sound-stamps/ui.js";

test("ECX standalone shows ECX units, local research and only the correct Classic handoff",()=>{
  const doc=layout(false,true);
  assert.match(doc,/https:\/\/ecx\.stampchain\.io\/create\/classic/);
  assert.match(doc,/szat\/vB/);
  assert.match(doc,/id="demo" hidden/);
  assert.match(doc,/Recursive preview/);
  assert.doesNotMatch(doc,/https:\/\/stampchain\.io|Bitcoin|Get wallet quote/);
});
test("native minting stays on its origin and both chains use sandboxed exports",()=>{
  for(const ecx of [true,false]){
    const doc=layout(true,ecx);
    assert.match(doc,/sandbox="allow-scripts"/);
    assert.match(doc,/id="demo" hidden/);
    assert.match(doc,/Get wallet quote/);
    assert.doesNotMatch(doc,/href="https:/);
    assert.match(doc,ecx?/eCash \(ECX\)/:/Bitcoin/);
    assert.doesNotMatch(doc,ecx?/Bitcoin/:/ECX|Recursive preview|szat/);
  }
  assert.match(layout(false),/https:\/\/stampchain\.io\/create\/classic/);
});
