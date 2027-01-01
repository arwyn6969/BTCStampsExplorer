# Shared ECX player experiment

This offline prototype has no minting or network code. No parent or child has been issued. The transaction ID in the tests is a fixture.

## Relation to the text projects

Arcade’s Gettysburg and Declaration examples split large archives across many ECX regtest transactions. A cover records the order and digests needed to recover one file. The Declaration uses 840 parts and an ECXM/2 cover. Its recorded Counterparty issuance and signature view describe a practice ledger. They do not establish mainnet indexing.

This experiment shares one player across **many songs**. Each child contains its own encoded audio, settings and title, plus a reference to a fixed JavaScript parent at `/s/<ECX transaction ID>`. The reference includes a SHA-256 integrity check. This follows the shared layout pattern in Stampchain’s recursive HTML text feature. Each child depends on continued access to that exact player. The existing standalone export remains portable. Splitting a single large song into parts would add manifest and transaction overhead, so try that only when one payload cannot fit.

## Measurements

The eight-second Midnight Dub fixture has 128,000 mono samples at 16 kHz. Both players used the same encoder output, first ink, looping and unity gains. The table counts complete UTF-8 payloads including the integrity pin. Every generated sample matched the corresponding standalone render. Both modes remain lossy compared with the input recording.

| Mode and encoder budget | Standalone bytes | Child bytes | Saved | Outputs before → after |
| --- | ---: | ---: | ---: | ---: |
| Score 4, 8 or 16 KiB | 1,992 | 809 | 59.4% | 63 → 26 |
| Spectral 4 KiB | 3,565 | 1,437 | 59.7% | 112 → 45 |
| Spectral 8 KiB | 4,975 | 2,629 | 47.2% | 156 → 83 |
| Spectral 16 KiB | 11,235 | 8,889 | 20.9% | 352 → 278 |

One parent supporting both modes costs **3,659 bytes and 115 outputs** once. The shared builder estimates 43,432 szats for the parent with one input and change, 333 szats per data output and a fee rate of 1 szat/vB. That pays back after four Score or two Spectral exports like these, before service charges. A dedicated Score player costs 1,654 bytes and a dedicated Spectral player costs 2,824 bytes. Actual quotes and savings depend on the encoded song and wallet.

## Arcade and browser checks

[Arcade](https://arcade.arwyn.party/#/music) measures the proposed child layout locally. Its fixed-length transaction reference and integrity digest occupy the same number of bytes as the offline test output. No child is exported. The preview derives break-even from the chosen fee rate, number of 32-byte outputs and the current ECX service fee when available.

Uploading the eight-second WAV through the public page gave a slightly different result from using the raw PCM fixture above. The browser decodes and resamples the WAV and uses its own filename as the title. At 1 szat/vB and a 7,500-szat service fee, the studio showed these estimates.

| Mode | Standalone bytes | Shared bytes | Standalone szats | Saved per track | Break-even |
| --- | ---: | ---: | ---: | ---: | ---: |
| Score | 1,976 | 793 | 31,004 | 13,912 | 4 tracks |
| Spectral | 4,987 | 2,641 | 66,348 | 27,448 | 2 tracks |

The shared player would cost an estimated 50,932 szats once at the same fee. Break-even counts separate mints. Increasing the edition quantity on one mint does not multiply the saving. The browser check used three local sandboxed frames with a synthetic tone. An integrity-pinned data URL played. A copy with one extra space and a missing script both remained disabled. This checks player behavior independently of network delivery.

The ECX content handler may redirect a JS request to a CDN. Its stamp header helper does not set `Access-Control-Allow-Origin` on JavaScript by default. A sandboxed child with an opaque origin needs CORS for the integrity check. Verify both the redirect and final response, JavaScript MIME and byte preservation against the published file. If needed, configure anonymous reads narrowly for the reviewed public player. Do not relax the iframe sandbox or remove integrity checking.

## Reproduce

Run `node --test scripts/sound-stamps/recursive.test.mjs` from the repository root with Node 22 or newer. The default fixture is synthetic. Set `PCM` to a local raw mono Float32 file at 16 kHz to print measurements for that file. The eight-second recording is excluded from the repository. The tests execute the generated scripts with a simulated Web Audio context. They exercise pause, resume, looping, adjusted levels, title escaping and invalid parent metadata.

## Before enabling paid use

1. Freeze the reviewed player bytes and digest. Obtain approval for the parent issuance. Verify the confirmed ECX chain, transaction, indexed payload and JavaScript MIME type independently. The prototype checks supplied fields only. Never fall back to a Bitcoin ID or a mutable URL.
2. Verify that the deployed ECX content host serves those bytes with the correct CORS and CSP behavior inside an `allow-scripts` sandbox. Test missing and modified content in the browser. Keep playback disabled on failure and offer the standalone export. Retain the original sandbox restrictions.
3. Confirm child indexing, actual service and miner fees, wallet review and playback with a controlled end-to-end test before offering a paid recursive mint.
