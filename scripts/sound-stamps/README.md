# Sound Stamps

This branch adds the studio to Bitcoin and eCash (ECX) under Create → Music at `/create/music`. The editor converts audio locally to a playable HTML Classic stamp. It never sends the uploaded recording to an encoding provider. The generated title defaults to the filename without the extension. Creators can change it before publication.

## Sound and size

Use a recent browser with Web Audio, module workers and JavaScript enabled. The studio accepts browser-decodable audio between 250 ms and six minutes, up to 80 MiB. Processing uses mono audio at 16 kHz. Compare Original, Score and Spectral at the same playback position. The first switch builds that take and subsequent switches reuse it. Level matching adjusts monitor gain only. Click the stamp to hear the actual export. Short loops yield the most detail. Voices, timbre and complex passages can sound substantially different.

- Spectral tracks sinusoidal components and residual noise envelopes. Long selections at low budgets give very sparse results. At a 1,024-sample analysis hop the encoder prioritises fundamentals and reduces residual noise. The exporter uses lossless entropy coding only when the packed music plus the standalone decoder is smaller.
- Score estimates a fixed tempo, places notes and percussion on a 4/4 sixteenth-note grid and reuses repeated bars. Score and the 8 KiB limit are the defaults. The export removes unused patterns and stores notes and playback parameters in compact arrays. The editor keeps the readable score. The Score tab in Code allows pattern, gain, tuning and arrangement edits. Changing the selection, size limit or tempo rebuilds the arrangement. Strudel export uses its own instrument sounds and grid alignment.
- The 4, 8, 16, 32 and 64 KiB limits include HTML, the renderer, artwork, metadata and encoded music. Reserved space keeps exports below the 65,535-byte OLGA framing threshold. The serialized renderer depends on the static JS source. Serve the modules directly without bundling or rewriting them.
- Compact displays a title and a play button. Optional Vinyl adds CSS artwork, animation and a timeline. The audio is identical. The output byte counts include all markup and code. When Vinyl exceeds the limit, Compact remains available.
- The preview estimate uses 333 base units per 32-byte data output, 43 vB per output and 192 vB of estimated overhead for one P2WPKH input and change. The editor's rate is illustrative. The native mint panel uses its own live rate, service charge and selected inputs. Additional editions share the same file.

## Mint and pricing

The studio asks the creator to confirm rights and the irreversible nature of publication before it passes a frozen HTML snapshot to the existing mint panel. Only that panel sends the generated player for estimates. It uses Classic numeric CPIDs, editions, locking, the existing terms and the connected wallet. The wallet signs and broadcasts only after transaction review.

Use Stampchain's existing `MINTING_SERVICE_FEE` in positive integer satoshis and `MINTING_SERVICE_FEE_ADDRESS` for the configured recipient on the selected chain. Verify both via `/config` before release. P2WPKH requires at least 294 sats and P2PKH at least 546 sats. The generic fixed-sats fallback does not replace the displayed fee. Missing or invalid settings prevent paid Sound Stamp issuance. No recipient, amount or production configuration is changed here.

The server recognises the exact HTML prefix or the reserved filename `sound-stamp.html`. It pins the operator payment for estimates and final builds, rejects mismatched overrides and checks the payment output. The Music client verifies the input amounts and ownership, exact encoded player bytes, dust, fee recipient, change and total before asking for confirmation. The existing server checks the Counterparty envelope and transaction size. No private signing keys enter the studio.

This charges for the Stampchain mint service. Conversion and source export are free. A person can modify the HTML and mint through another route. Marker recognition cannot enforce a royalty or a universal paywall.

## ECX release

Deploy this change to the existing ECX operator service with its established `CHAIN=ecx` configuration. The default Bitcoin production workflow targets a different service. Keep the configured ECX fee recipient, node, wallet adapter and broadcast policy. The Music flow checks the page, header, public configuration and PSBT chain before the signing prompt. ECX requires the replay marker at locktime 499999998 with a non-final input and uses the existing ECX broadcaster. A disabled `ECX_BROADCAST_ENABLED` allows estimates and prevents the live build. Confirm a successful node response before showing a transaction ID. A failed handoff needs a wallet history check before retrying.

[Arcade](https://arcade.arwyn.party/#/music) has a separate ECX checkout. **Check live estimate** uses a same-size test payload. A wallet quote shares the generated file and public address with Arcade and Stampchain after creator consent. Signing requires Wonder Wallet. Arcade checks the ECX transaction, reserves a receipt before relay and distinguishes submission, confirmation and stamp indexing. If direct checkout is unavailable, export the HTML and upload it to [eSTAMPS Classic](https://ecx.stampchain.io/create/classic). A 1,551-byte test tone opened and played inside Classic. The pre-wallet estimate was 26,221 base units including 16,317 for 49 outputs, 2,404 for mining and 7,500 for service. That is an observation for one file, not a configured price.

[Recursive playback](RECURSION.md) is available to audition in Arcade. A recursive export or mint depends on a verified ECX player. This branch adds anonymous script delivery for the reviewed release only. The native music page issues standalone files.

## Validation before release

Run from a complete checkout with the repository's standard tooling.

```sh
deno task check
deno task check:imports
node --test scripts/sound-stamps/*.test.mjs
(cd tests && DENO_ENV=test SKIP_REDIS_CONNECTION=true deno test -A --no-check unit/soundStampFee.test.ts unit/soundStampMint.test.ts unit/soundStampCors.test.ts unit/soundStampDelivery.test.ts unit/ecxGate.test.ts unit/utils/pageMetadata.test.ts)
```

On staging, upload a rights-cleared track, audition both modes, download the HTML and play it offline. Confirm there is no music payload request until the user selects Get wallet quote. Exercise a fee change and wallet cancellation. Confirm that an unsigned transaction recovers the same HTML through the OLGA decoder. Check a separately authorised low-cost issuance, indexing and user-initiated audio on the stamp detail page before opening paid traffic. Verify ECX offers Classic and Music in navigation, retains its other route restrictions and includes Music in the sitemap.

### ECX operator checks

Follow the [ECX deployment procedure](https://github.com/stampchain-io/stampchain.io/pull/1318) using a clean build of the reviewed commit. Keep the previous release directory. On the ECX host, run the following from that checkout with Node 22 or newer. Replace the example loopback address with the actual staging origin.

```sh
node scripts/sound-stamps/check-ecx.mjs http://127.0.0.1:8000
```

After switching the ECX service, check the public domain from the same checkout.

```sh
node scripts/sound-stamps/check-ecx.mjs
```

The command checks the Music route, page and configuration chain markers, sitemap, exact static files, reviewed renderer digest and the configured fee on a generated test tone. It posts one `dryRun: true` estimate with no address or wallet. A missing page, altered module, incorrect fee or non-estimate response fails the check. The command never signs, broadcasts or registers a player. A passing result does not prove broadcast is enabled or that the indexer accepts a player. If production fails, compare origin and CDN responses, including the one-hour sitemap cache. Revert the service to the previous directory if necessary. Already published transactions remain public.
