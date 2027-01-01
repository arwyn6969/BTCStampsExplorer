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

## Reproduce

Run `node --test scripts/sound-stamps/recursive.test.mjs` from the repository root with Node 22 or newer. The default fixture is synthetic. Set `PCM` to a local raw mono Float32 file at 16 kHz to print measurements for that file. The eight-second recording is excluded from the repository. The tests execute the generated scripts with a simulated Web Audio context. They exercise pause, resume, looping, adjusted levels, title escaping and invalid parent metadata.

## Before enabling paid use

1. Freeze the reviewed player bytes and digest. Obtain approval for the parent issuance. Verify the confirmed ECX chain, transaction, indexed payload and JavaScript MIME type independently. The prototype checks supplied fields only. Never fall back to a Bitcoin ID or a mutable URL.
2. Verify that the deployed ECX content host serves those bytes with the correct CORS and CSP behavior inside an `allow-scripts` sandbox. Test missing and modified content in the browser. Keep playback disabled on failure and offer the standalone export. Retain the original sandbox restrictions.
3. Confirm child indexing, actual service and miner fees, wallet review and playback with a controlled end-to-end test before offering a paid recursive mint.
