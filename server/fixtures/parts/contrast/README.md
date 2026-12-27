# Selected areas and visible markings

These are public development examples. They can be sent to Gemini for authorized tests. Never use them for training, independent evaluation or fitment. The expected families are visual annotations for testing. A printed string can demonstrate transcription without establishing a replacement part number.

| Local file | Source on Wikimedia Commons | Credit | Terms | Stored size |
| --- | --- | --- | --- | --- |
| subaru.jpg | [BRZ engine bay](https://commons.wikimedia.org/wiki/File:Engine_room_of_Subaru_BRZ.JPG) | Tokumeigakarinoaoshima | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1600 × 1200 |
| siena.jpg | [Fiat Siena lighting](https://commons.wikimedia.org/wiki/File:FiatSiena-headlights-fog.JPG) | Julo | Public domain | 2048 × 1536 |
| defender.jpg | [Defender door](https://commons.wikimedia.org/wiki/File:Land_Rover_Defender_110_%28L316%29_-_left_side_-_part_of_front_door%2C_door_handle%2C_hinge_of_rear_door.jpg) | Pittigrilli | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1536 × 2048 |
| pickup-engine.jpg | [Toyota pickup engine bay](https://commons.wikimedia.org/wiki/File:Toyota_Pickup_N100_Engine_Bay_3VZE.jpg) | Roach350 | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2032 × 868 |
| ecoboost-engine.jpg | [Turbocharger side of an engine](https://commons.wikimedia.org/wiki/File:Turboside2.0.jpg) | Dana60Cummins | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1489 × 1189 |
| plug.jpg | [Spark plug](https://commons.wikimedia.org/wiki/File:Sparkplug3.jpg) | Ren206, current revision by Soerfm | Public domain | 440 × 1439 |
| oil-filter.jpg | [Cutaway oil filter](https://commons.wikimedia.org/wiki/File:Engine_oil_filter_cutaway.JPG) | Harrikkamies | Public domain | 2048 × 1536 |
| link.jpg | [Fusible link](https://commons.wikimedia.org/wiki/File:Fusible_link_%28burned%29.jpg) | Chamelion117 | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1755 × 1707 |

## Preparation

The source files checked on December 27, 2026 are identified by SHA-256 in [the fixture manifest](../../../../scripts/part-photo-fixtures.mjs). Inspect the release on the source page before replacing an image. Do not pass captions, filenames, target names or expected markings to the model.

1. Use the app's `compressImageDataUrl` in Chromium 148.0.7778.96 with a 2048-pixel maximum edge and JPEG quality 0.85. This applies the source orientation and drops camera metadata. The door is portrait.
2. Keep just the engine area of two images with `createFocusedScanCrop` in selection mode at JPEG quality 0.90. The normalized rectangles in x, y, width, height order are `[.004, .43, .992, .565]` for the pickup and `[.155, .22, .727, .774]` for the turbocharger view. These crops exclude a hood label and people at the edge. Do not send those uncropped sources.
3. Use the committed JPEGs for all comparisons. Encoders may vary. The script checks each stored hash before use. All target coordinates refer to the stored image.

The two visible lamps, two door components and the adjacent engine parts test whether changing the selection changes the answer. The markings check pairs a stamped spark-plug band with plain ceramic ribs, a marked window with its nearby handle, a fuse rating and exposed filter media. The oil-filter caption has a product code that cannot be read on the selected pleats. A diagram of tire markings was rejected during review and is absent from the photo set.
