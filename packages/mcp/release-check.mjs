// Standalone SDK consumer. Uses an isolated simulated shopper and never prints credentials.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
const url = new URL(process.env.RELEASE_URL);
const response = await fetch(new URL("/api/eval/token",url),{
  method:"POST", headers:{"Content-Type":"application/json"},
  body: JSON.stringify({diet:"veg",allergens:["peanut"],city:"Bengaluru",budget:500})
});
assert(response.ok);
const {token} = await response.json();
assert(token);
const client = new Client({name:"release-check",version:"1"});
const headers = {Authorization:"Bearer "+token};
await client.connect(new StreamableHTTPClientTransport(new URL("/mcp",url),{requestInit:{headers}}));
try {
  const {tools}=await client.listTools();
  const required=["search_restaurants","get_menu","add_to_cart","view_cart","preview_order","place_order","track_order","cancel_order"];
  for(const name of required){
    const t=tools.find(t=>t.name===name);
    assert(t?.inputSchema && t?.outputSchema,name);
  }
  console.log(tools.length,"tools, all required schemas present");
  const call=async(name,args={},expectedError=false)=>{
    const r=await client.callTool({name,arguments:args});
    assert.equal(!!r.isError,expectedError,name);
    console.log(name,expectedError?"rejected as expected":"OK");
    if (expectedError) return;
    return r.structuredContent ?? JSON.parse(r.content[0].text);
  };
  const results=await call("search_restaurants",{query:"dosa",max_price:300});
  const top=results.top_dishes[0];
  assert(top && top.price<=300 && top.veg_type==="veg" && !top.allergens.includes("peanut"));
  await call("get_menu",{restaurant_id:top.restaurant_id});
  await call("add_to_cart",{dish_id:top.id,quantity:1});
  assert.equal((await call("view_cart")).total_inr,top.price);
  const preview=await call("preview_order");
  await call("place_order",{},true);
  const {order_id}=await call("place_order",{confirmation_id:preview.confirmation_id});
  await call("place_order",{confirmation_id:preview.confirmation_id},true);
  assert.equal((await call("track_order",{order_id})).status,"PLACED");
  assert.equal((await call("cancel_order",{order_id})).status,"CANCELLED");
  assert.equal((await call("track_order",{order_id})).status,"CANCELLED");
} finally { await client.close(); }
