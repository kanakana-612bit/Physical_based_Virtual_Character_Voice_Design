# Seed screening and final F0

Four pilot runs compare 4, 10, 20 and 35 screening steps with a 40-step generation. Each run uses the same ten seeds, reference profile, phrase and generation settings. The target fundamental frequency (F0) is 247.07 Hz. WORLD measures the median voiced F0 over up to the first three seconds of each generated signal.

| Screening steps | Paired seeds | Pearson r | Spearman ρ | Mean absolute difference (semitones) | Selection regret (semitones) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 10 | 0.543666 | 0.357576 | 1.159469 | 0.000000 |
| 10 | 10 | 0.559388 | 0.369697 | 1.015292 | 0.947855 |
| 20 | 10 | 0.616062 | 0.357576 | 1.024410 | 1.366500 |
| 35 | 10 | 0.858573 | 0.624242 | 0.400001 | 0.000000 |

Selection regret measures the extra final-stage target error incurred by choosing a seed from its screening result. At four and 35 steps, screening selected the seed that also came closest to the target at 40 steps. The 35-step screen had the strongest rank correlation for this set (ρ = 0.624242).

Each run includes a generation configuration, per-seed F0 and timing measurements in JSON and CSV, and a JSON summary of the statistics above. The configuration records the model, guidance, duration scale and SHA-256 digests of the input profile, spoken text and voice caption. Matching digests across runs identify the shared inputs.
