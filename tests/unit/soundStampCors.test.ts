import { assertEquals } from "@std/assert";
import { reviewedEcxPlayer } from "$lib/utils/stamps/soundStampCors.ts";
import { library } from "$/static/sound-stamps/recursive.js";

const player = library();
const id = "a1".repeat(32);
const route = "/s/" + id;
const url = (path = route) => new URL(path, "https://ecx.stampchain.io");
const file = (body: string = player, mime = "text/javascript") =>
  new Response(body, { headers: { "Content-Type": mime } });

Deno.test("only the pinned ECX player under /s/<txid> gets a CORS response", async () => {
  for (const mime of ["text/javascript", "application/javascript; charset=utf-8"]) {
    assertEquals(await reviewedEcxPlayer("ecx", url(), file(player, mime)), player);
  }
  assertEquals(await reviewedEcxPlayer("bitcoin", url(), file()), null);
  for (const path of [
    "/s/A123",
    "/s/" + "0".repeat(64),
    route + ".js",
    route + "?file=script",
    "/content/" + id,
    "/s/nested/" + id,
  ]) {
    assertEquals(await reviewedEcxPlayer("ecx", url(path), file()), null);
  }
  for (const response of [
    file(player, "text/html"),
    file(player, "text/javascript; charset=us-ascii"),
    file(player + " "),
    file("!" + player.slice(1)),
    Response.redirect("https://stampchain.io/"),
    new Response(player, {
      status: 206,
      headers: { "Content-Type": "text/javascript" },
    }),
  ]) {
    assertEquals(await reviewedEcxPlayer("ecx", url(), response), null);
    assertEquals(response.bodyUsed, false);
  }
});
