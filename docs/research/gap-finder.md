# Five regional bus experiments

Run `python3 scripts/build_network_gaps.py` from the root to reproduce the public JSON and print the table below. [Frozen inputs](corridors.json) contain the observed times, raw commuting counts in both directions, road requests, stop coordinates and context links. All sources accessed 2026-12-27. These are hypotheses to test in the builder. There is no claim of agency endorsement or observed passenger counts.

## Measuring the gap

* Retain all 24 previous markets, substituting the adjacent bus platforms at Niagara Falls, Guelph and Bramalea. Try eight more including campus, airport and cross-region corridors. The [Metrolinx business plan §5.3](https://assets.metrolinx.com/image/upload/v1786730425/Documents/corporate/2026-27_Metrolinx_Business_Plan_EN.pdf#page=25) emphasizes fast, productive highway connections between centres. The [Concord case](https://assets.metrolinx.com/image/upload/v1681487859/Images/Metrolinx/2023_03_Highway_7-Concord_GO_Station_IBC_Final.pdf#page=48) illustrates express bus integration. Neither specifies our shortlist.
* Use [Metrolinx GTFS](https://assets.metrolinx.com/raw/upload/v1683228856/Documents/Metrolinx/Open%20Data/GO-GTFS.zip), version 20261221140914, Wednesday January 6, 2027. Every proposed stop has a scheduled bus visit. Scan departure-ordered connections from 06:00 to before 10:00 at origin. Allow endpoints within 500 m, at most four rides, pickup/drop restrictions and six minutes between rides at matching station names within 500 m (strip trailing Bus). Keep shortest elapsed journey including actual connections, ignoring access and first wait. In the input, go records minutes, rides, departure minute and each line, alighting ID and arrival minute. Missing paths stay unrankable. Times are GO-only. Local connections may beat these times, particularly within York.
* Exclude a one-seat GO journey either direction all day. Checked local trip stop lists for both endpoint radii in either order across all dates in the [Mobility Database snapshots](https://files.mobilitydatabase.org/feeds_v2.csv) for Burlington, Oakville, Durham, YRT, MiWay, Milton, Brampton and HSR (IDs in localFeeds, download at https://files.mobilitydatabase.org/mdb-724/latest.zip substituting ID). No local through match. Feed periods vary. This screen cannot exclude private operators, future changes or a direct service beyond those radii.
* Proposed time is a planning estimate. Replay each linked [OSRM](https://project-osrm.org/) driving path over OpenStreetMap through all stops, allow 25% for slower running, round up to minutes and add two minutes per intermediate stop. Car routing does not certify bus clearance, stop permissions or peak traffic. All allowances and thresholds below are model choices.
* Sum [2021 Census 98-10-0459-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=9810045901) both directions between endpoint municipalities (Hamilton city, not township). Multiply by two journeys and the mean of the two regions’ daily transit plus GO train shares, [2022 Transportation Tomorrow Survey](https://dmg.utoronto.ca/wp-content/uploads/2025/08/2022-TTS-Travel-Summaries-TTS-Area-v5.pdf) 2022n resident tables pp. 48–104 and 136. This demand proxy D ignores station catchments, pandemic effects and non-work trips. Campus and tourist markets can be understated, especially Niagara. Never read this as a boarding forecast.
* Suggest hourly service, half-hourly at D ≥ 1,000. Estimate annual hours as (twice running minutes + 20 layover) × 16 / headway × 312.5 equivalent days × 1.10 for positioning. Price at C$150–286/hour, an uncertain planning bracket informed by [electric BRT at $102](https://assets.metrolinx.com/image/upload/v1663237565/Documents/Metrolinx/2019-01-24-DSBRT_Final-for-Publication_updated.pdf) and [TTC system target $286 for 2026, p.4](https://www.toronto.ca/wp-content/uploads/2026/03/95c0-2026-Public-Book-TTC-V1.pdf#page=4). Excludes capital and tolls. C = midpoint / (312.5 × smaller of D and 55 seats × departures both directions).
* Score out of 100. Cap each component at its weight and floor at zero. Add 30 × √(D/1000), 25 × minutes saved/60, 15 × transfers removed/2, 20 × 25/C and 10/3 each for an observed path, ≥100 commuters each direction and ≥1,000 in at least one direction. All three yield medium confidence, otherwise low. A single weekday and municipality proxies preclude high confidence. Require positive savings, reject repeated market or identical stop pair segment, take first five. A below-cutoff score reflects the component shortfalls visible in that row.

## Results

Confederation wins on time and cost, Cornell on the long scheduled detour via Union and Highway 407 on low estimated cost and strong demand. Malton removes two changes in a large market. Cooksville removes three with less demand but avoids duplicating a selected segment. Appleby and Bramalea repeat Bronte–Streetsville and Renforth–Port Credit respectively. See each card’s sources in the input for the [Peel plan](https://peelregion.ca/sites/default/files/2024-08/long-range-transportation-plan.pdf#page=42), hospital, airport employment zone, terminals and municipal context. Suggested audiences are interpretations.

| Corridor | Commuters | D | GO min / changes | Est. min | Est. $/ride | Points | Decision |
|---|---:|---:|---:|---:|---:|---:|---|
| Confederation ↔ Streetsville | 6435 | 707.85 | 117 / 2 | 55 | 11.74 | 95.24 | Selected |
| Cornell ↔ Maple | 7320 | 585.6 | 135 / 2 | 43 | 11.58 | 92.96 | Selected |
| Hwy 407 ↔ Port Credit | 8785 | 878.5 | 100 / 1 | 48 | 8.44 | 87.29 | Selected |
| Appleby ↔ Streetsville | 6055 | 484.4 | 94 / 3 | 48 | 15.31 | 85.05 | Shared segment with higher pick |
| Malton ↔ Milton | 9840 | 787.2 | 82 / 2 | 53 | 10.24 | 83.7 | Selected |
| Bramalea ↔ Port Credit | 62625 | 7515.0 | 79 / 1 | 44 | 3.92 | 82.08 | Shared segment with higher pick |
| Cooksville ↔ Georgetown | 4340 | 347.2 | 104 / 3 | 59 | 25.42 | 81.1 | Selected |
| Aldershot ↔ Meadowvale | 6055 | 484.4 | 83 / 2 | 49 | 15.58 | 80.05 | Below cutoff |
| Oakville ↔ Pearson Airport Terminal 1 | 17050 | 1364.0 | 67 / 1 | 46 | 10.5 | 76.25 | Below cutoff |
| Milton ↔ Port Credit | 9840 | 787.2 | 72 / 1 | 52 | 10.07 | 72.45 | Same market as higher pick |
| Aurora ↔ Hwy 407 | 2010 | 160.8 | 127 / 2 | 55 | 51.7 | 71.7 | Below cutoff |
| Aurora ↔ Cornell | 1760 | 140.8 | 135 / 2 | 48 | 52.68 | 70.75 | Below cutoff |
| Mount Joy ↔ Whitby | 1960 | 137.2 | 112 / 2 | 54 | 59.66 | 68.66 | Below cutoff |
| Bradford ↔ Hwy 407 | 1720 | 86.0 | 151 / 2 | 75 | 126.41 | 62.75 | Below cutoff |
| Pickering ↔ Cornell | 2020 | 141.4 | 84 / 1 | 37 | 42.51 | 60.13 | Below cutoff |
| Hamilton GO Centre ↔ Pearson Airport Terminal 1 | 6435 | 707.85 | 79 / 0 | 73 | 15.0 | 57.74 | Direct GO 40 |
| McMaster University ↔ Square One | 6435 | 707.85 | 58 / 0 | 55 | 11.74 | 56.49 | Direct GO 41 |
| Mount Pleasant ↔ Oakville | 3610 | 288.8 | 84 / 1 | 73 | 36.76 | 51.81 | Below cutoff |
| Brampton ↔ Hamilton GO Centre | 1615 | 177.65 | 98 / 2 | 83 | 66.95 | 51.36 | Below cutoff |
| Kitchener ↔ Milton | 490 | 29.4 | 132 / 2 | 70 | 348.01 | 49.91 | Below cutoff |
| Guelph Central ↔ Milton | 1265 | 63.25 | 106 / 2 | 65 | 151.65 | 49.59 | Below cutoff |
| Ajax ↔ Old Elm | 205 | 14.35 | 158 / 2 | 52 | 552.57 | 47.83 | Below cutoff |
| Bronte ↔ Georgetown | 855 | 34.2 | 125 / 1 | 60 | 261.77 | 46.62 | Below cutoff |
| Aldershot ↔ Milton | 2570 | 102.8 | 75 / 1 | 46 | 69.67 | 46.38 | Below cutoff |
| Bradford ↔ Old Elm | 90 | 4.5 | 179 / 2 | 58 | 1932.61 | 45.6 | Below cutoff |
| Bradford ↔ Gormley | 380 | 19.0 | 431 / 1 | 52 | 417.34 | 41.17 | Below cutoff |
| University of Waterloo Terminal ↔ Niagara Falls | 20 | 1.2 | 213 / 3 | 161 | 18224.8 | 41.07 | Below cutoff |
| Cambridge Smart Centre ↔ Bramalea | 855 | 85.5 | 100 / 1 | 69 | 118.17 | 40.09 | Below cutoff |
| Brampton ↔ McMaster University | 1615 | 177.65 | 80 / 1 | 77 | 62.63 | 39.38 | Below cutoff |
| Guelph Central ↔ Niagara Falls | 20 | 1.0 | 182 / 2 | 145 | 19823.47 | 34.72 | Below cutoff |
| Durham College Campus/Ontario Tech University ↔ Cornell | 1490 | 104.3 | 29 / 0 | 46 | 68.67 | 26.97 | Direct GO 56 |
| Guelph Central ↔ Hwy 407 | 215 | 15.05 | 81 / 1 | 107 | 994.25 | 15.02 | No saving |
