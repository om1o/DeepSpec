# Public-domain vehicle photos for selected-part checks

These two original Wikimedia Commons JPEGs show installed components. The
photographers released both images into the public domain. We downloaded the
originals unchanged over HTTPS and visually checked each full image for people
and license plates. Neither was visible. Neither JPEG reported GPS tags.

Use these images for development checks, including authorized live identification
tests. Keep filenames, source captions, expected answers and vehicle details out
of the model input when testing vision alone. The targets are visual annotations
without independent review. Exclude both photos from held-out accuracy claims.

| Original JPEG | Author and subject | Provenance and rights | Pixels | Bytes |
| --- | --- | --- | --- | ---: |
| [Camry_3SFE.JPG](https://upload.wikimedia.org/wikipedia/commons/e/e0/Camry_3SFE.JPG) | Phatfantom68, 1991 Toyota Camry DX engine bay | [Source](https://commons.wikimedia.org/wiki/File:Camry_3SFE.JPG) · [Public domain](https://commons.wikimedia.org/wiki/File:Camry_3SFE.JPG#Licensing) | 800 × 600 | 127800 |
| [Ford_Mustang_.jpg](https://upload.wikimedia.org/wikipedia/commons/d/d1/Ford_Mustang_.jpg) | IFCAR, white Ford Mustang | [Source](https://commons.wikimedia.org/wiki/File:Ford_Mustang_.jpg) · [Public domain](https://commons.wikimedia.org/wiki/File:Ford_Mustang_.jpg#Licensing) | 2100 × 948 | 173719 |

## Proposed selections

Each rectangle uses `[x, y, width, height]` as fractions of the full image,
measured from the upper left. Test each selection separately to check whether
changing the target changes the answer on the same photo.

| Photo | Likely target | Rectangle | Visible evidence and ambiguity |
| --- | --- | --- | --- |
| Camry | Alternator | `[0.215, 0.225, 0.170, 0.205]` | Vented metal housing with electrical lead. Cable and brackets overlap it. No readable model label. |
| Camry | Oil dipstick handle | `[0.273, 0.555, 0.065, 0.078]` | Small yellow loop. The dipstick itself is hidden and the fluid type is uncertain. Accept a generic dipstick handle. |
| Mustang | Front grille | `[0.030, 0.490, 0.160, 0.145]` | Dark front opening with horizontal bar. The inset badge is only part of the selection. |
| Mustang | Front wheel and tire assembly | `[0.292, 0.565, 0.147, 0.350]` | Round tire, white sidewall stripe and metallic wheel cover. The cover hides the underlying wheel construction. |

## SHA-256 of each original

```text
8908893d5a21ac420da137057f98c248fe81bbf803486a432930ed2b16e8d288  Camry_3SFE.JPG
38992b6c3abb2a93d5ab83a2b1842af27dcc2a3a1585d3bb05ba7ea97059d68b  Ford_Mustang_.jpg
```
