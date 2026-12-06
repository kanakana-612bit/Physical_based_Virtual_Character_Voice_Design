# Voice evaluation protocol

The evaluator measures generated WAVs and compares their pitch, spectral shape, delivery and waveform quality. Each candidate has its own record, so differences can be traced back to a particular utterance and generation condition.

## Measurements

| Group | Measurements |
| --- | --- |
| Source and prosody | WORLD estimates the fundamental frequency (F0) across voiced frames. The report includes the median, percentiles, contour slope, voiced fraction and, when a target is supplied, pitch error in semitones. |
| Spectral shape | Spectral centroid, 85% energy roll-off, flatness, tilt, energy ratios across frequency bands and MFCC-like descriptors. |
| Delivery | Activity, pauses, level dynamics and, when the manifest supplies spoken text, characters per second. |
| Waveform quality | Duration, peak, RMS level, clipping ratio, DC offset, zero-crossing rate and abrupt sample changes. Warning flags identify conditions such as low level and possible clipping. |

The evaluator converts WAV input to mono at 16 kHz for analysis. The short-time spectral and delivery measurements use 40 ms frames spaced 10 ms apart.

## Inputs and reports

Use the evaluation command with a candidate WAV. The following example evaluates a candidate against a reference with a target of 220 Hz.

```text
python evaluate_voice.py --input candidate.wav --reference reference.wav --target-f0 220
```

The Windows and Linux evaluation launchers accept the same options. Repeat `--input` and `--reference` to include more files or WAV collections. Use `--output` to select the report destination. An optional `--manifest` links each WAV by filename to its text, text ID and target F0. A matching observation ID also links the request, model, timing and generated-audio digest.

| Report | Contents |
| --- | --- |
| `evaluation.json` | Candidate and reference records, generation provenance when available, group measurements and comparisons. |
| `features.csv` | One row per candidate with numeric features for statistical analysis. |
| `EVALUATION_REPORT.md` | A summary of duration, F0, target error, level, clipping, reference distance and warning flags for each candidate. |

## Controlled comparison

1. Select passages from the supplied Japanese evaluation set and use the same passages in each condition.
2. Fix the model, caption, seed, inference steps and postprocessing for the baseline. Generate and evaluate every passage.
3. Change one control and repeat. Compare the results for matching passages and retain the per-file records alongside the group summaries.

The report compares each candidate with each reference for source and prosody, spectral shape, and delivery. A combined distance pools the features from those groups. With at least three records across candidates and references, the evaluator standardizes shared numeric features against the pooled sample and calculates the root mean square of their standardized differences. Keeping the sample set fixed gives distances on a common scale.

An optional SpeechBrain ECAPA adapter computes a separate pairwise cosine similarity for speaker embeddings. Select it with `--speaker-backend speechbrain-ecapa` and specify the model with `--speaker-model`. The record includes the embedding dimension and digest along with the model metadata. Use a common model for comparisons across candidate and reference signals.
