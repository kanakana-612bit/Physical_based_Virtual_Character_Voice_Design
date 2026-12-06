# Seed and inference-step benchmarks

The **Seed / F0** experiment measures how well a low-step generation predicts the median fundamental frequency (F0) of a final-step generation with the same seed. **段階別安定性** measures how acoustic features change as the inference step count increases. Both tools are available in **実験・診断**.

## Seed / F0 protocol

1. Select the profile and set the reading text, caption, target F0, seed range, and two step counts. An exported design profile, intermediate voice profile, or project ZIP can supply defaults.
2. Generate the screening and final WAVs with the same model, seed, utterance, caption, guidance, and duration scale for each pair. Each output is generated from the selected seed. The benchmark measures the synthesized pitch before pitch correction.
3. Analyze the beginning of each WAV over the selected interval. WORLD estimates the F0 contour using DIO and StoneMask. The median is calculated over voiced frames. Each trial also records voiced-frame ratio, source duration, and elapsed generation and analysis time.
4. Compare the seed selected by screening with the one closest to the target in the final-step set.

| Setting | Range | Default |
| --- | --- | --- |
| Number of consecutive seeds | 2–100 | 10 |
| Screening and final step counts | 4–100, with the screening count below the final count | 4 and 40 |
| Analysis interval | 0.2–60 s, up to the waveform duration | 3 s |
| Target F0 | 60–500 Hz | Taken from the selected profile or the benchmark defaults |

With the Designer service and synthesis runtime active, the same benchmark can be run using `benchmark_f0.bat` on Windows or `bash benchmark_f0.sh` on Linux. The launchers accept `--profile`, `--samples`, `--seed-start`, `--low-steps`, `--final-steps`, `--analysis-seconds`, and `--target-f0`.

## Interpreting the seed results

| Summary field | Interpretation |
| --- | --- |
| `complete_pairs` | Number of seeds with both measurements. |
| `pearson_low_to_final_f0` | Linear correlation between screening and final median F0 in Hz. |
| `spearman_low_to_final_f0` | Correlation between the rankings of those same F0 values. Tied values share their average rank. |
| `mean_absolute_low_to_final_semitones` | Mean magnitude of the change in pitch between the two step counts. |
| `selection_regret_semitones` | Final target error of the seed selected by screening minus the smallest final target error across all seeds. A value of zero means the selected seed achieved the smallest final error. |

Target error is the magnitude of the pitch interval between the measured and target F0, calculated as `abs(12 × log2(measured / target))` in semitones. The result contains the WAVs, trial measurements in JSON and CSV, generation settings, and a JSON summary. A partial trials file records each completed measurement while the job runs.

In the archived comparison below, ten paired seeds were evaluated at each screening interval with a 40-step final generation. The table reports results for that comparison.

| Screening steps | Linear correlation | Rank correlation | Mean pitch difference (semitones) | Selection regret (semitones) |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 0.543666 | 0.357576 | 1.159469 | 0.000000 |
| 10 | 0.559388 | 0.369697 | 1.015292 | 0.947855 |
| 20 | 0.616062 | 0.357576 | 1.024410 | 1.366500 |
| 35 | 0.858573 | 0.624242 | 0.400001 | 0.000000 |

## Inference-step stability

For each seed, the stability tool generates WAVs independently at 4, 8, 12, 16, and 20 steps. The default three seeds produce 15 WAVs. Each measurement uses the 20-step audio for that seed as its reference.

The tool compares source and prosody, spectral timbre features, and delivery. Each feature difference is divided by the greatest of 15% of either value's magnitude and 0.05. The combined distance is the root mean square of the resulting differences. The report also gives the median F0 difference in semitones. The earliest stable step is the first step at which the distance and all subsequent distances meet the tool's threshold of 2.5.

The experiment returns trial measurements, an aggregate summary, and a Markdown report. The same acoustic feature groups are documented in the [voice evaluation protocol](EVALUATION_PROTOCOL.md).
