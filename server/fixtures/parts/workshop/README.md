# Workshop and roadside photo checks

All 15 pictures are development fixtures. These are real public photos for checking selection, visual clues and transcription. No private uploads are included. Keep the pictures and their source files out of training and held-out comparisons. Rights and credits are from the linked file descriptions, reviewed December 27, 2026.

| File | Source on Wikimedia Commons | Credit | Terms | Stored pixels |
| --- | --- | --- | --- | --- |
| lever-shock.jpg | [Lever arm shock absorber](https://commons.wikimedia.org/wiki/File:GAZ_M-21_hydraulic_lever_arm_shock_absorber.jpg) | DL24 | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2048 × 1151 |
| heater-core.jpg | [Heater core behind the dashboard](https://commons.wikimedia.org/wiki/File:BMW_E32_heater_core.jpg) | Rpvdk | Public domain | 1024 × 768 |
| trailer-socket.jpg | [Trailer socket, back view](https://commons.wikimedia.org/wiki/File:7pin_trailer_socket.jpg) | Aebion | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2048 × 922 |
| clutch-disc.jpg | [Clutch disc and hub springs](https://commons.wikimedia.org/wiki/File:Clutchdisc.jpg) | Sonett72, current revision by Amux | Public domain | 450 × 500 |
| ford-engine.jpg | [Ford V6 engine bay](https://commons.wikimedia.org/wiki/File:42LV6_front_left.jpg) | Shadow460 | Public domain | 1280 × 960 |
| timing-belt.jpg | [Timing belt on an RB30E](https://commons.wikimedia.org/wiki/File:Timing_belt_RB30E.jpg) | RB30DE | Public domain | 800 × 1017 |
| climate-control.jpg | [Air conditioning control](https://commons.wikimedia.org/wiki/File:PKW-Klimaanlage-Schaltersymbol.jpg) | Mattes | Public domain | 2048 × 1536 |
| console.jpg | [Dashboard and pedals](https://commons.wikimedia.org/wiki/File:Centralconsole.jpg) | Vishalsh521 | Public domain | 2048 × 1536 |
| lightning.jpg | [Ford F-150 Lightning charge port](https://commons.wikimedia.org/wiki/File:Ford_F-150_Lightning_charging_port.jpg) | WMrapids | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2048 × 1536 |
| ariya-view.jpg | [Nissan Ariya fast charge port](https://commons.wikimedia.org/wiki/File:Nissan_Ariya,_CHAdeMO_fast_charging_port,_2022.jpg) | Kazyakuruma | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 1159 × 879 |
| valve.jpg | [Tire valve stem](https://commons.wikimedia.org/wiki/File:Tire_valve_stem-cap_off.jpg) | CZmarlin / Christopher Ziemnowicz | Public domain | 2048 × 1536 |
| corolla.jpg | [Corolla tire and wheel cover](https://commons.wikimedia.org/wiki/File:Corolla_Steel_Wheel.jpg) | Colin Venable | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 2048 × 1536 |
| wiper-view.jpg | [Windshield wiper](https://commons.wikimedia.org/wiki/File:Windshield_Wiper_2.jpg) | Wesha, edited by A7N8X | Public domain | 2048 × 661 |
| tergifaro.jpg | [Headlight wiper](https://commons.wikimedia.org/wiki/File:Tergifaro.jpg) | A7N8X | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | 733 × 387 |
| taillight-view.jpg | [Jaguar rear light](https://commons.wikimedia.org/wiki/File:Jaguar_X308_taillight_and_badge_closeup.jpg) | Magnus Bäck | Public domain | 1495 × 838 |

## Preparation

Originals went through the scanner’s browser JPEG conversion with a 2,048-pixel maximum edge and quality 0.85. This removes EXIF data. Only the following views were cropped further in the browser, to exclude distracting surroundings and reflections. The normalized coordinates give left, top, width and height in that order, relative to the converted image.

- ariya-view.jpg · 0.422, 0.201, 0.566, 0.643
- wiper-view.jpg · 0, 0.379, 1, 0.43
- taillight-view.jpg · 0.24, 0.225, 0.73, 0.614

The [fixture manifest](../../../../scripts/part-photo-fixtures.mjs) pins the SHA-256 digests of original files, any intermediate views and stored images. Regions refer to stored images. The live checks send image bytes and selection coordinates through the app's server functions. The request does not contain the source caption, expected family, alias list or filename.

## What the labels mean

- The six groups use 32 distinct rectangles. Six of those rectangles are reused for text checks. A second selection on one car is a different task on the same vehicle.
- Source titles and captions establish the pictured items. The smaller component labels are development annotations. The Ford engine photographer identifies a clutch reservoir. Its appearance alone cannot establish the connected circuit. The heater photo has a green arrow in the source.
- Charging checks distinguish the inlet from its cover and controls. See [Ford's F-150 Lightning manual, page 215](https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/2025_Ford_F150_Lightning_OM_ENG_v1.pdf#page=215), [Nissan's Ariya manual, page 38](https://www.nissan.co.jp/SP/OM/ARIYA/2201/manual_t00um5mp0a.pdf#page=38) and [U.S. Department of Energy charging connector information](https://afdc.energy.gov/fuels/electricity-stations). The two inlet tests require the connector family. A generic charging port answer is too broad for these tests.
- The Corolla photographer identifies the hubcap over the steel wheel. The size test checks the characters on the visible sidewall. A matching reading does not establish the correct tire for the car.
- The amber corner lens is next to a headlamp. The test checks the location and component family. The photo cannot establish which lights work, the bulb type, or whether a function is shared.
